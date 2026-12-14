import "server-only";

import { grantReferidoCupo, consumeReferidoCupoFifo } from "@/app/lib/referido-cupos";
import { loadRegistroIp, telefonoDigitsForMatch } from "@/app/lib/referidos-antifraude";

export const TIPO_DESCUENTO_ALOJAMIENTO = "descuento_alojamiento";
export const DESCUENTO_ALOJAMIENTO_EUR = 5;
export const DESCUENTO_ALOJAMIENTO_MIN_EUR = 60;
export const ORIGEN_BIENVENIDA = "bienvenida";
export const ORIGEN_REFERIDO = "referido";

/**
 * ¿La línea de precio califica para aplicar el descuento?
 * @param {number|string|null|undefined} precioTotal
 */
export function qualifiesForDescuentoAlojamiento(precioTotal) {
  const n = Number(precioTotal);
  return Number.isFinite(n) && n >= DESCUENTO_ALOJAMIENTO_MIN_EUR;
}

/**
 * Importe de descuento a aplicar (0 o 5). Máx. 1 por reserva; no supera el total
 * tras crédito.
 */
export function computeDescuentoAlojamientoAplicado({
  precioTotal,
  creditoAplicado = 0,
  hasCupoDisponible = false,
}) {
  if (!hasCupoDisponible) return 0;
  if (!qualifiesForDescuentoAlojamiento(precioTotal)) return 0;
  const total = Number(precioTotal) || 0;
  const credito = Math.max(0, Number(creditoAplicado) || 0);
  const maxDesc = Math.max(0, total - credito);
  return Math.min(DESCUENTO_ALOJAMIENTO_EUR, maxDesc);
}

export function tarjetaTrasDescuento({
  precioTotal,
  creditoAplicado = 0,
  descuentoAplicado = 0,
}) {
  const total = Number(precioTotal) || 0;
  const credito = Math.max(0, Number(creditoAplicado) || 0);
  const desc = Math.max(0, Number(descuentoAplicado) || 0);
  return Math.round((total - credito - desc) * 100) / 100;
}

/**
 * Cliente referidor: si ya reservó mascotas/niños → cupo sin comisión;
 * si no → descuento alojamiento (0 % comisión de cliente).
 */
export async function resolvePremioTipoParaReferidorCliente(
  supabaseAdmin,
  referidorId,
) {
  if (!referidorId) return TIPO_DESCUENTO_ALOJAMIENTO;

  const { data, error } = await supabaseAdmin
    .from("bookings")
    .select("id, services!inner(vertical)")
    .eq("cliente_id", referidorId)
    .in("services.vertical", ["mascotas", "ninos"])
    .limit(1);

  if (error) {
    console.error(
      "[descuento-alojamiento] resolvePremioTipo:",
      error.message,
    );
    return TIPO_DESCUENTO_ALOJAMIENTO;
  }
  if (data?.length) return "cliente";
  return TIPO_DESCUENTO_ALOJAMIENTO;
}

/**
 * Antifraude bienvenida: huella compartida o IP+teléfono con otra cuenta
 * que ya recibió bienvenida.
 */
export async function evaluateBienvenidaDescuentoAntifraud(
  supabaseAdmin,
  userId,
) {
  const empty = { block: false, senales: [] };
  if (!userId) return empty;
  const senales = [];

  const { data: myFps } = await supabaseAdmin
    .from("user_card_fingerprints")
    .select("fingerprint")
    .eq("user_id", userId);
  const fps = (myFps || []).map((r) => r.fingerprint).filter(Boolean);
  if (fps.length) {
    const { data: others } = await supabaseAdmin
      .from("user_card_fingerprints")
      .select("user_id")
      .in("fingerprint", fps)
      .neq("user_id", userId)
      .limit(20);
    const otherIds = [...new Set((others || []).map((r) => r.user_id))];
    if (otherIds.length) {
      const { data: gifted } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .in("id", otherIds)
        .not("descuento_alojamiento_bienvenida_at", "is", null)
        .limit(1);
      if (gifted?.length) {
        senales.push("card_fingerprint");
      }
    }
  }

  const ip = await loadRegistroIp(supabaseAdmin, userId);
  const { data: me } = await supabaseAdmin
    .from("profiles")
    .select("telefono")
    .eq("id", userId)
    .maybeSingle();
  const myDigits = telefonoDigitsForMatch(me?.telefono);

  if (ip && myDigits) {
    const { data: sameIp } = await supabaseAdmin
      .from("user_consents")
      .select("user_id")
      .eq("source", "registro")
      .eq("ip_address", ip)
      .neq("user_id", userId)
      .limit(50);
    const cand = [...new Set((sameIp || []).map((r) => r.user_id))];
    if (cand.length) {
      const { data: profiles } = await supabaseAdmin
        .from("profiles")
        .select("id, telefono, descuento_alojamiento_bienvenida_at")
        .in("id", cand)
        .not("descuento_alojamiento_bienvenida_at", "is", null);
      for (const p of profiles || []) {
        if (telefonoDigitsForMatch(p.telefono) === myDigits) {
          senales.push("registro_ip");
          senales.push("telefono");
          break;
        }
      }
    }
  }

  return { block: senales.length > 0, senales };
}

/**
 * Concede bienvenida 1× (idempotente).
 */
export async function ensureBienvenidaDescuentoAlojamiento(
  supabaseAdmin,
  userId,
  opts = {},
) {
  if (!supabaseAdmin || !userId) {
    return { granted: false, reason: "missing_args" };
  }

  const { data: profile, error } = await supabaseAdmin
    .from("profiles")
    .select("id, role, descuento_alojamiento_bienvenida_at")
    .eq("id", userId)
    .maybeSingle();

  if (error || !profile) {
    return { granted: false, reason: "profile_error" };
  }
  if (profile.role === "proveedor") {
    return { granted: false, reason: "proveedor" };
  }
  if (profile.descuento_alojamiento_bienvenida_at) {
    return { granted: false, reason: "already", already: true };
  }

  if (opts.skipAntifraud !== true) {
    const antifraud = await evaluateBienvenidaDescuentoAntifraud(
      supabaseAdmin,
      userId,
    );
    if (antifraud.block) {
      return {
        granted: false,
        reason: "antifraude",
        senales: antifraud.senales,
      };
    }
  }

  const { data: claimed, error: claimErr } = await supabaseAdmin
    .from("profiles")
    .update({
      descuento_alojamiento_bienvenida_at: new Date().toISOString(),
    })
    .eq("id", userId)
    .is("descuento_alojamiento_bienvenida_at", null)
    .select("id")
    .maybeSingle();

  if (claimErr) {
    return { granted: false, reason: "claim_error" };
  }
  if (!claimed) {
    return { granted: false, reason: "already", already: true };
  }

  try {
    const cupoId = await grantReferidoCupo(supabaseAdmin, {
      referidorId: userId,
      tipo: TIPO_DESCUENTO_ALOJAMIENTO,
      logId: null,
      origen: ORIGEN_BIENVENIDA,
    });
    return { granted: true, cupoId };
  } catch (err) {
    console.error(
      "[descuento-alojamiento] grant bienvenida:",
      err?.message || err,
    );
    await supabaseAdmin
      .from("profiles")
      .update({ descuento_alojamiento_bienvenida_at: null })
      .eq("id", userId);
    return { granted: false, reason: "grant_error" };
  }
}

/**
 * Cupo disponible más próximo a caducar.
 */
export async function loadDescuentoAlojamientoDisponible(
  supabaseAdmin,
  userId,
) {
  if (!userId) return null;
  const { data, error } = await supabaseAdmin
    .from("referido_cupos")
    .select("id, caduca_at, origen, concedido_at")
    .eq("referidor_id", userId)
    .eq("tipo", TIPO_DESCUENTO_ALOJAMIENTO)
    .eq("estado", "disponible")
    .gt("caduca_at", new Date().toISOString())
    .order("caduca_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error("[descuento-alojamiento] load:", error.message);
    return null;
  }
  return data || null;
}

export async function countDescuentosAlojamientoDisponibles(
  supabaseAdmin,
  userId,
) {
  if (!userId) return 0;
  const { count, error } = await supabaseAdmin
    .from("referido_cupos")
    .select("id", { count: "exact", head: true })
    .eq("referidor_id", userId)
    .eq("tipo", TIPO_DESCUENTO_ALOJAMIENTO)
    .eq("estado", "disponible")
    .gt("caduca_at", new Date().toISOString());
  if (error) return 0;
  return Number(count) || 0;
}

/**
 * Consume FIFO un descuento al crear la reserva (idempotente por booking/claim).
 */
export async function consumeDescuentoAlojamientoFifo(
  supabaseAdmin,
  userId,
  { bookingId = null, claimKey = null } = {},
) {
  return consumeReferidoCupoFifo(
    supabaseAdmin,
    userId,
    TIPO_DESCUENTO_ALOJAMIENTO,
    { bookingId, claimKey },
  );
}

export async function retirarDescuentoUsadoEnBooking(
  supabaseAdmin,
  bookingId,
) {
  if (!supabaseAdmin || !bookingId) return { ok: false };
  try {
    const { data, error } = await supabaseAdmin.rpc(
      "retirar_cupo_usado_en_booking",
      {
        p_booking_id: bookingId,
        p_tipo: TIPO_DESCUENTO_ALOJAMIENTO,
      },
    );
    if (error) {
      console.error(
        "[descuento-alojamiento] retirar usado:",
        error.message,
      );
      return { ok: false, error: error.message };
    }
    return { ok: true, ...(data || {}) };
  } catch (err) {
    console.error(
      "[descuento-alojamiento] retirar usado excepción:",
      err?.message || err,
    );
    return { ok: false, error: err?.message || String(err) };
  }
}
