import { createClient as createServiceClient } from "@supabase/supabase-js";
import {
  classifySexualesForSupportDigest,
  daysUntilSexualesCaduca,
  resolveProviderEmailLang,
  resolveSexualesExpiryAction,
  resolveSupportNotificationEmail,
  sexualesCaducaYmd,
  todayYmdUtc,
} from "@/app/lib/cert-sexuales-caducidad";
import { isExcludedFromUserEmailSequences } from "@/app/lib/email-sequence-recipients";
import { sendPlatformEmail } from "@/app/lib/send-platform-email";

function getAdmin() {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    return null;
  }
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

/**
 * Proveedores con anuncio/vertical de niñera o aprobación de docs de niñera.
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 */
export async function fetchNinerasProviders(admin) {
  const { data: ninosServices, error: svcErr } = await admin
    .from("services")
    .select("proveedor_id")
    .eq("vertical", "ninos");

  if (svcErr) throw new Error(svcErr.message);

  const ids = new Set(
    (ninosServices || []).map((r) => r.proveedor_id).filter(Boolean),
  );

  const { data: approved, error: apErr } = await admin
    .from("profiles")
    .select("id")
    .eq("role", "proveedor")
    .eq("ninos_documentacion_aprobada", true);

  if (apErr) throw new Error(apErr.message);
  for (const row of approved || []) {
    if (row.id) ids.add(row.id);
  }

  if (ids.size === 0) return [];

  const idList = [...ids];
  const { data: profiles, error: pErr } = await admin
    .from("profiles")
    .select(
      "id, nombre, apellido, idiomas, ninos_documentacion_aprobada, doc_antecedentes_sexuales_emitido_at, cert_sexuales_aviso30_at, cert_sexuales_aviso7_at",
    )
    .in("id", idList);

  if (pErr) throw new Error(pErr.message);
  return profiles || [];
}

async function pauseNinosServices(admin, proveedorId) {
  const { data, error } = await admin
    .from("services")
    .update({ disponible: false })
    .eq("proveedor_id", proveedorId)
    .eq("vertical", "ninos")
    .eq("disponible", true)
    .select("id");

  if (error) throw new Error(error.message);
  return (data || []).length;
}

async function markAviso(admin, proveedorId, kind, nowIso) {
  /** @type {Record<string, string>} */
  const patch = {};
  if (kind === "aviso30") {
    patch.cert_sexuales_aviso30_at = nowIso;
  } else if (kind === "aviso7") {
    patch.cert_sexuales_aviso7_at = nowIso;
    // Evita un aviso30 posterior tras haber avisado a 7 días.
    patch.cert_sexuales_aviso30_at = nowIso;
  }
  const { error } = await admin
    .from("profiles")
    .update(patch)
    .eq("id", proveedorId);
  if (error) throw new Error(error.message);
}

async function revokeNinosDocs(admin, proveedorId) {
  const { error } = await admin
    .from("profiles")
    .update({
      ninos_documentacion_aprobada: false,
      ninos_documentacion_aprobada_at: null,
      ninos_documentacion_aprobada_por: null,
    })
    .eq("id", proveedorId)
    .eq("ninos_documentacion_aprobada", true);
  if (error) throw new Error(error.message);
}

/**
 * Cron: avisos 30/7, caducidad (revoca + pausa anuncios ninos) y resumen a soporte.
 * @param {{
 *   supabaseAdmin?: import("@supabase/supabase-js").SupabaseClient,
 *   now?: Date,
 *   sendEmail?: typeof sendPlatformEmail,
 * }} [deps]
 */
export async function runCertSexualesCaducidad(deps = {}) {
  const admin = deps.supabaseAdmin || getAdmin();
  if (!admin) {
    return {
      scanned: 0,
      aviso30: 0,
      aviso7: 0,
      caducados: 0,
      paused: 0,
      support_sent: false,
      errors: ["Configuración incompleta del servidor (Supabase admin)."],
    };
  }

  const now = deps.now instanceof Date ? deps.now : new Date();
  const today = todayYmdUtc(now);
  const nowIso = now.toISOString();
  const sendEmail = deps.sendEmail || sendPlatformEmail;

  const stats = {
    scanned: 0,
    aviso30: 0,
    aviso7: 0,
    caducados: 0,
    paused: 0,
    support_sent: false,
    errors: /** @type {string[]} */ ([]),
  };

  /** @type {Array<{ id: string, nombre: string, emitidoAt: string|null, caducaYmd?: string, daysLeft?: number }>} */
  const caducaEn30 = [];
  /** @type {Array<{ id: string, nombre: string, emitidoAt: string|null }>} */
  const caducadosHoy = [];
  /** @type {Array<{ id: string, nombre: string }>} */
  const sinFecha = [];

  let profiles = [];
  try {
    profiles = await fetchNinerasProviders(admin);
  } catch (err) {
    stats.errors.push(err?.message || String(err));
    return stats;
  }

  stats.scanned = profiles.length;

  for (const profile of profiles) {
    const nombre =
      [profile.nombre, profile.apellido].filter(Boolean).join(" ").trim() ||
      "proveedor";
    const approved = profile.ninos_documentacion_aprobada === true;
    const emitidoAt = profile.doc_antecedentes_sexuales_emitido_at;

    const digest = classifySexualesForSupportDigest({
      emitidoAt,
      approved,
      today,
    });
    if (digest === "sin_fecha") {
      sinFecha.push({ id: profile.id, nombre });
    } else if (digest === "caduca_en_30") {
      const emitidoYmd = String(emitidoAt).slice(0, 10);
      caducaEn30.push({
        id: profile.id,
        nombre,
        emitidoAt: emitidoYmd,
        caducaYmd: sexualesCaducaYmd(emitidoYmd),
        daysLeft: daysUntilSexualesCaduca(emitidoYmd, today),
      });
    } else if (digest === "caducado_hoy") {
      caducadosHoy.push({
        id: profile.id,
        nombre,
        emitidoAt: String(emitidoAt).slice(0, 10),
      });
    }

    const action = resolveSexualesExpiryAction({
      emitidoAt,
      approved,
      aviso30At: profile.cert_sexuales_aviso30_at,
      aviso7At: profile.cert_sexuales_aviso7_at,
      today,
    });
    if (!action) continue;

    const lang = resolveProviderEmailLang(profile.idiomas);

    try {
      if (action.kind === "caducado") {
        await revokeNinosDocs(admin, profile.id);
        const paused = await pauseNinosServices(admin, profile.id);
        stats.paused += paused;
        stats.caducados += 1;

        if (!isExcludedFromUserEmailSequences(profile.id)) {
          const mail = await sendEmail({
            tipo: "cert_sexuales_caducado",
            user_id: profile.id,
            nombre,
            lang,
            caduca_ymd: action.caducaYmd,
          });
          if (!mail.ok) {
            stats.errors.push(
              `${profile.id}: email caducado: ${mail.error || mail.status}`,
            );
          }
        }

        // Asegurar que aparece en el digest de hoy si aún no (ya aprobado→revocado).
        if (!caducadosHoy.some((r) => r.id === profile.id)) {
          caducadosHoy.push({
            id: profile.id,
            nombre,
            emitidoAt: action.emitidoYmd,
          });
        }
        continue;
      }

      if (action.kind === "aviso7") {
        if (!isExcludedFromUserEmailSequences(profile.id)) {
          const mail = await sendEmail({
            tipo: "cert_sexuales_aviso7",
            user_id: profile.id,
            nombre,
            lang,
            days_left: action.daysLeft,
            caduca_ymd: action.caducaYmd,
          });
          if (!mail.ok) {
            stats.errors.push(
              `${profile.id}: email aviso7: ${mail.error || mail.status}`,
            );
          }
        }
        await markAviso(admin, profile.id, "aviso7", nowIso);
        stats.aviso7 += 1;
        continue;
      }

      if (action.kind === "aviso30") {
        if (!isExcludedFromUserEmailSequences(profile.id)) {
          const mail = await sendEmail({
            tipo: "cert_sexuales_aviso30",
            user_id: profile.id,
            nombre,
            lang,
            days_left: action.daysLeft,
            caduca_ymd: action.caducaYmd,
          });
          if (!mail.ok) {
            stats.errors.push(
              `${profile.id}: email aviso30: ${mail.error || mail.status}`,
            );
          }
        }
        await markAviso(admin, profile.id, "aviso30", nowIso);
        stats.aviso30 += 1;
      }
    } catch (err) {
      stats.errors.push(`${profile.id}: ${err?.message || String(err)}`);
    }
  }

  const hasDigest =
    caducaEn30.length > 0 || caducadosHoy.length > 0 || sinFecha.length > 0;

  if (hasDigest) {
    const mail = await sendEmail({
      tipo: "admin_cert_sexuales_resumen",
      to: resolveSupportNotificationEmail(),
      caduca_en_30: caducaEn30,
      caducados_hoy: caducadosHoy,
      sin_fecha: sinFecha,
      today,
    });
    stats.support_sent = mail.ok === true;
    if (!mail.ok) {
      stats.errors.push(
        `soporte resumen: ${mail.error || mail.status}`,
      );
    }
  }

  return stats;
}
