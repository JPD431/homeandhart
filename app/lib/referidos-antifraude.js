import { normalizeTelefono } from "@/app/lib/profile-telefono";
import { resolveSupportNotificationEmail } from "@/app/lib/cert-sexuales-caducidad";
import { sendPlatformEmail } from "@/app/lib/send-platform-email";

export const MOTIVO_ANTIFRAUDE_TARJETA = "antifraude_tarjeta";
export const MOTIVO_ANTIFRAUDE_IP_TELEFONO = "antifraude_ip_telefono";
export const SENAL_CARD = "card_fingerprint";
export const SENAL_IP = "registro_ip";
export const SENAL_TELEFONO = "telefono";

export const EMAIL_TIPO_REFERIDO_RETENIDO = "soporte_referido_retenido";

/**
 * Digitos E.164-ish para comparar teléfonos con/sin +.
 * @param {unknown} raw
 */
export function telefonoDigitsForMatch(raw) {
  const n = normalizeTelefono(raw);
  if (!n) return "";
  return n.replace(/\D/g, "");
}

/**
 * @param {import("@supabase/supabase-js").SupabaseClient} supabaseAdmin
 * @param {string} userId
 * @returns {Promise<string | null>}
 */
export async function loadRegistroIp(supabaseAdmin, userId) {
  if (!userId) return null;
  const { data, error } = await supabaseAdmin
    .from("user_consents")
    .select("ip_address")
    .eq("user_id", userId)
    .eq("source", "registro")
    .not("ip_address", "is", null)
    .order("accepted_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("[referidos-antifraude] loadRegistroIp:", error.message);
    return null;
  }
  const ip = typeof data?.ip_address === "string" ? data.ip_address.trim() : "";
  return ip || null;
}

/**
 * Compara señales entre referidor e invitado.
 * @returns {Promise<{
 *   card_fingerprint: boolean,
 *   registro_ip: boolean,
 *   telefono: boolean,
 *   senales: string[],
 * }>}
 */
export async function collectReferidoAntifraudSignals(
  supabaseAdmin,
  referidorId,
  referidoId,
) {
  const empty = {
    card_fingerprint: false,
    registro_ip: false,
    telefono: false,
    senales: [],
  };
  if (!referidorId || !referidoId || referidorId === referidoId) {
    return empty;
  }

  const senales = [];

  // (a) Huella de tarjeta compartida
  const { data: refFingerprints, error: fpErr } = await supabaseAdmin
    .from("user_card_fingerprints")
    .select("fingerprint")
    .eq("user_id", referidorId);

  let cardMatch = false;
  if (fpErr) {
    console.error("[referidos-antifraude] fingerprints referidor:", fpErr.message);
  } else if (refFingerprints?.length) {
    const fps = refFingerprints.map((r) => r.fingerprint).filter(Boolean);
    if (fps.length) {
      const { data: overlap, error: ovErr } = await supabaseAdmin
        .from("user_card_fingerprints")
        .select("fingerprint")
        .eq("user_id", referidoId)
        .in("fingerprint", fps)
        .limit(1);
      if (ovErr) {
        console.error("[referidos-antifraude] fingerprints overlap:", ovErr.message);
      } else if (overlap?.length) {
        cardMatch = true;
        senales.push(SENAL_CARD);
      }
    }
  }

  // (b) IP de registro
  const [ipRef, ipInv] = await Promise.all([
    loadRegistroIp(supabaseAdmin, referidorId),
    loadRegistroIp(supabaseAdmin, referidoId),
  ]);
  const ipMatch = Boolean(ipRef && ipInv && ipRef === ipInv);
  if (ipMatch) senales.push(SENAL_IP);

  // (c) Teléfono
  const { data: profiles, error: pErr } = await supabaseAdmin
    .from("profiles")
    .select("id, telefono")
    .in("id", [referidorId, referidoId]);

  let phoneMatch = false;
  if (pErr) {
    console.error("[referidos-antifraude] perfiles teléfono:", pErr.message);
  } else {
    const byId = Object.fromEntries((profiles || []).map((p) => [p.id, p]));
    const d1 = telefonoDigitsForMatch(byId[referidorId]?.telefono);
    const d2 = telefonoDigitsForMatch(byId[referidoId]?.telefono);
    if (d1 && d2 && d1 === d2) {
      phoneMatch = true;
      senales.push(SENAL_TELEFONO);
    }
  }

  return {
    card_fingerprint: cardMatch,
    registro_ip: ipMatch,
    telefono: phoneMatch,
    senales,
  };
}

/**
 * Decide si retener, conceder con nota, o conceder limpio.
 * @param {{ card_fingerprint: boolean, registro_ip: boolean, telefono: boolean, senales?: string[] }} signals
 * @returns {{
 *   action: 'retain' | 'grant_with_note' | 'grant',
 *   motivo: string | null,
 *   senales: string[],
 * }}
 */
export function decideReferidoAntifraud(signals = {}) {
  const senales = Array.isArray(signals.senales)
    ? [...signals.senales]
    : [];

  if (signals.card_fingerprint) {
    if (!senales.includes(SENAL_CARD)) senales.push(SENAL_CARD);
    return {
      action: "retain",
      motivo: MOTIVO_ANTIFRAUDE_TARJETA,
      senales,
    };
  }

  if (signals.registro_ip && signals.telefono) {
    if (!senales.includes(SENAL_IP)) senales.push(SENAL_IP);
    if (!senales.includes(SENAL_TELEFONO)) senales.push(SENAL_TELEFONO);
    return {
      action: "retain",
      motivo: MOTIVO_ANTIFRAUDE_IP_TELEFONO,
      senales,
    };
  }

  if (signals.registro_ip) {
    if (!senales.includes(SENAL_IP)) senales.push(SENAL_IP);
    return {
      action: "grant_with_note",
      motivo: null,
      senales: [SENAL_IP],
    };
  }

  return { action: "grant", motivo: null, senales: [] };
}

/**
 * Email a soporte (idempotente vía email_logs).
 */
export async function notifySoporteReferidoRetenido(
  supabaseAdmin,
  {
    referidorId,
    referidoId,
    bookingId,
    motivo,
    senales = [],
  },
) {
  if (!referidorId || !referidoId || !bookingId) {
    return { sent: false, reason: "missing_args" };
  }

  const { data: existing } = await supabaseAdmin
    .from("email_logs")
    .select("id")
    .eq("user_id", referidoId)
    .eq("tipo", EMAIL_TIPO_REFERIDO_RETENIDO)
    .eq("booking_id", bookingId)
    .limit(1)
    .maybeSingle();

  if (existing) {
    return { sent: false, reason: "already_sent" };
  }

  const to = resolveSupportNotificationEmail();
  const mail = await sendPlatformEmail({
    tipo: "soporte_referido_retenido",
    to,
    data: {
      to,
      referidor_id: referidorId,
      referido_id: referidoId,
      booking_id: bookingId,
      motivo,
      senales,
    },
  });

  if (!mail?.ok) {
    console.error(
      "[referidos-antifraude] email soporte falló:",
      mail?.error || mail,
    );
    return { sent: false, reason: "email_error" };
  }

  const { error: logErr } = await supabaseAdmin.from("email_logs").insert({
    user_id: referidoId,
    tipo: EMAIL_TIPO_REFERIDO_RETENIDO,
    booking_id: bookingId,
  });
  if (logErr) {
    console.error("[referidos-antifraude] email_logs:", logErr.message);
  }

  return { sent: true };
}
