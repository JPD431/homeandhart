/**
 * Solicitudes de cierre de cuenta cuando el borrado está bloqueado.
 * No cierra la cuenta automáticamente al desbloquearse: solo registra /
 * marca lista_para_revisar para intervención humana.
 */

import { sendPlatformEmail } from "@/app/lib/send-platform-email";
import { resolveAccountAnonymizeBlockReason } from "@/app/lib/account-anonymize-blocks";
import { countActiveBookingsBlockingDelete } from "@/app/lib/delete-account-active-bookings";

export const ACCOUNT_DELETION_OPEN_STATES = Object.freeze([
  "abierta",
  "lista_para_revisar",
]);

/**
 * Días desde created_at para avisar a ADMIN de que el plazo de un mes se acerca.
 * responded_at marca que ya se envió ese aviso (una sola vez).
 */
export const ACCOUNT_DELETION_DEADLINE_WARN_DAYS = 25;

/**
 * @param {unknown} reason
 * @returns {string}
 */
export function normalizeDeletionBlockReason(reason) {
  const r = String(reason || "").trim();
  return r || "unknown";
}

/**
 * Mensaje de UI (es/en) tras registrar la solicitud en un 409.
 * @param {'es'|'en'|string} [lang]
 */
export function messageForRegisteredDeletionRequest(lang = "es") {
  if (String(lang).toLowerCase().startsWith("en")) {
    return "We have registered your account closure request. We will process it as soon as the blocking reason is resolved and will reply within one month at the latest.";
  }
  return "Hemos registrado tu solicitud de cierre de cuenta. La tramitaremos en cuanto se resuelva el motivo del bloqueo y te responderemos como máximo en un mes.";
}

/**
 * Busca una solicitud aún abierta del usuario.
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {string} userId
 */
export async function findOpenAccountDeletionRequest(admin, userId) {
  const { data, error } = await admin
    .from("account_deletion_requests")
    .select("id, user_id, block_reason, estado, created_at")
    .eq("user_id", userId)
    .in("estado", [...ACCOUNT_DELETION_OPEN_STATES])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data || null;
}

/**
 * Registra la solicitud si no hay otra abierta. Avisa a ADMIN_EMAIL solo al crear.
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {{ userId: string, blockReason: string, email?: string|null }} input
 * @returns {Promise<{ created: boolean, id: string|null, email_ok?: boolean }>}
 */
export async function registerAccountDeletionRequest(admin, input) {
  const userId = input?.userId;
  const blockReason = normalizeDeletionBlockReason(input?.blockReason);
  if (!userId) {
    return { created: false, id: null };
  }

  const existing = await findOpenAccountDeletionRequest(admin, userId);
  if (existing?.id) {
    return { created: false, id: existing.id };
  }

  const { data, error } = await admin
    .from("account_deletion_requests")
    .insert({
      user_id: userId,
      block_reason: blockReason,
      estado: "abierta",
    })
    .select("id")
    .single();

  if (error) throw error;

  const mail = await sendPlatformEmail({
    tipo: "admin_account_deletion_request",
    request_id: data.id,
    user_id: userId,
    block_reason: blockReason,
    email: input.email || null,
  });

  return {
    created: true,
    id: data.id,
    email_ok: mail?.ok === true,
  };
}

/**
 * ¿La cuenta sigue bloqueada para borrado?
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {string} userId
 * @param {string|null|undefined} [email]
 */
export async function isAccountDeletionStillBlocked(admin, userId, email) {
  const blockReason = await resolveAccountAnonymizeBlockReason(
    admin,
    userId,
    email || null,
    { ignoreCredito: true },
  );
  if (blockReason) {
    return { blocked: true, reason: blockReason };
  }
  const active = await countActiveBookingsBlockingDelete(admin, userId);
  if (active > 0) {
    return { blocked: true, reason: "active_bookings" };
  }
  return { blocked: false, reason: null };
}

/**
 * Marca solicitudes abiertas como lista_para_revisar si ya no hay bloqueo.
 * NO cierra la cuenta. Avisa a ADMIN_EMAIL por cada una marcada.
 * Cableada en el cron diario vía runAccountDeletionRequestsCron.
 *
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {{ limit?: number }} [opts]
 */
export async function markReadyAccountDeletionRequests(admin, opts = {}) {
  const limit = Math.min(Math.max(Number(opts.limit) || 50, 1), 200);
  const { data: openRows, error } = await admin
    .from("account_deletion_requests")
    .select("id, user_id, block_reason, estado")
    .eq("estado", "abierta")
    .not("user_id", "is", null)
    .order("created_at", { ascending: true })
    .limit(limit);

  if (error) throw error;

  const stats = {
    scanned: (openRows || []).length,
    marked_ready: 0,
    still_blocked: 0,
    errors: [],
  };

  for (const row of openRows || []) {
    try {
      const { data: authData } = await admin.auth.admin.getUserById(row.user_id);
      const email = authData?.user?.email || null;
      const status = await isAccountDeletionStillBlocked(
        admin,
        row.user_id,
        email,
      );
      if (status.blocked) {
        stats.still_blocked += 1;
        continue;
      }

      const { error: updErr } = await admin
        .from("account_deletion_requests")
        .update({ estado: "lista_para_revisar" })
        .eq("id", row.id)
        .eq("estado", "abierta");

      if (updErr) {
        stats.errors.push(`${row.id}: ${updErr.message}`);
        continue;
      }

      stats.marked_ready += 1;
      await sendPlatformEmail({
        tipo: "admin_account_deletion_ready",
        request_id: row.id,
        user_id: row.user_id,
        block_reason: row.block_reason,
        email,
      });
    } catch (err) {
      stats.errors.push(`${row.id}: ${err?.message || err}`);
    }
  }

  return stats;
}

/**
 * ¿Debe enviarse el aviso de plazo (25 días abiertos, sin responded_at)?
 * @param {{ created_at?: string|null, responded_at?: string|null, resolved_at?: string|null, estado?: string }} row
 * @param {Date} [now]
 * @param {number} [warnDays]
 */
export function shouldWarnAccountDeletionDeadline(
  row,
  now = new Date(),
  warnDays = ACCOUNT_DELETION_DEADLINE_WARN_DAYS,
) {
  if (!row || row.resolved_at) return false;
  if (!ACCOUNT_DELETION_OPEN_STATES.includes(row.estado)) return false;
  if (row.responded_at) return false;
  const createdMs = new Date(row.created_at).getTime();
  if (!Number.isFinite(createdMs)) return false;
  const ageMs = now.getTime() - createdMs;
  const thresholdMs = Number(warnDays) * 24 * 60 * 60 * 1000;
  return ageMs >= thresholdMs;
}

/**
 * Tras cierre exitoso de cuenta: marca solicitudes abiertas/lista_para_revisar
 * como resuelta. No lanza: si falta la tabla o falla el update, registra y sigue.
 *
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {string} userId
 * @param {{ now?: Date|string|number }} [opts]
 * @returns {Promise<{ updated: number, errors: string[] }>}
 */
export async function resolveOpenAccountDeletionRequestsOnAccountClosed(
  admin,
  userId,
  opts = {},
) {
  const stats = { updated: 0, errors: [] };
  if (!admin || !userId) {
    stats.errors.push("missing_args");
    return stats;
  }

  const now = opts.now ? new Date(opts.now) : new Date();
  const resolvedAt = now.toISOString();

  try {
    const { data, error } = await admin
      .from("account_deletion_requests")
      .update({
        estado: "resuelta",
        resolved_at: resolvedAt,
      })
      .eq("user_id", userId)
      .in("estado", [...ACCOUNT_DELETION_OPEN_STATES])
      .select("id");

    if (error) {
      const msg = error.message || String(error);
      console.error(
        "[account-deletion-requests] resolve_on_close:",
        msg,
      );
      stats.errors.push(msg);
      return stats;
    }

    stats.updated = (data || []).length;
    return stats;
  } catch (err) {
    const msg = err?.message || String(err);
    console.error("[account-deletion-requests] resolve_on_close:", msg);
    stats.errors.push(msg);
    return stats;
  }
}

/**
 * Avisa una sola vez a ADMIN_EMAIL si la solicitud lleva ≥25 días abierta
 * sin resolverse. Usa responded_at como marca de “ya avisado del plazo”.
 * NO cierra la cuenta.
 *
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {{ limit?: number, now?: Date|string|number }} [opts]
 */
export async function notifyOverdueAccountDeletionRequests(admin, opts = {}) {
  const limit = Math.min(Math.max(Number(opts.limit) || 50, 1), 200);
  const now = opts.now ? new Date(opts.now) : new Date();
  const cutoffIso = new Date(
    now.getTime() -
      ACCOUNT_DELETION_DEADLINE_WARN_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();

  const { data: rows, error } = await admin
    .from("account_deletion_requests")
    .select("id, user_id, block_reason, estado, created_at, responded_at, resolved_at")
    .in("estado", [...ACCOUNT_DELETION_OPEN_STATES])
    .is("responded_at", null)
    .is("resolved_at", null)
    .lte("created_at", cutoffIso)
    .order("created_at", { ascending: true })
    .limit(limit);

  if (error) throw error;

  const stats = {
    scanned: (rows || []).length,
    warned: 0,
    errors: [],
  };

  for (const row of rows || []) {
    try {
      if (!shouldWarnAccountDeletionDeadline(row, now)) continue;

      const mail = await sendPlatformEmail({
        tipo: "admin_account_deletion_deadline",
        request_id: row.id,
        user_id: row.user_id,
        block_reason: row.block_reason,
        created_at: row.created_at,
      });

      if (!mail?.ok) {
        stats.errors.push(
          `${row.id}: email_failed:${mail?.error || "unknown"}`,
        );
        continue;
      }

      const { error: updErr } = await admin
        .from("account_deletion_requests")
        .update({ responded_at: now.toISOString() })
        .eq("id", row.id)
        .is("responded_at", null);

      if (updErr) {
        stats.errors.push(`${row.id}: ${updErr.message}`);
        continue;
      }

      stats.warned += 1;
    } catch (err) {
      stats.errors.push(`${row.id}: ${err?.message || err}`);
    }
  }

  return stats;
}
