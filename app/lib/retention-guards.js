/**
 * Helpers puros de retención (testables, sin server-only).
 */

import {
  INACTIVE_WARNING_GRACE_DAYS,
  MESSAGE_INCIDENCIA_PROTECT_MONTHS,
} from "@/app/lib/retention-policy";

export const INACTIVE_WARNING_TIPO = "cuenta_inactiva_aviso";

export const REEMBOLSO_BLOQUEA_ESTADOS = Object.freeze(["pendiente", "fallido"]);

/**
 * ¿El aviso de inactividad sigue siendo válido?
 * Inválido si no hay aviso, o si el usuario volvió a entrar después del aviso.
 * @param {string|null|undefined} warnedAt
 * @param {string|null|undefined} lastSignInAt
 * @returns {boolean}
 */
export function isInactiveWarningStillValid(warnedAt, lastSignInAt) {
  if (!warnedAt) return false;
  const warnMs = new Date(warnedAt).getTime();
  if (!Number.isFinite(warnMs)) return false;
  if (lastSignInAt) {
    const loginMs = new Date(lastSignInAt).getTime();
    if (Number.isFinite(loginMs) && loginMs > warnMs) return false;
  }
  return true;
}

/**
 * ¿Han pasado `graceDays` completos desde el aviso?
 * @param {string|null|undefined} warnedAt
 * @param {number} [graceDays]
 * @param {Date} [now]
 */
export function hasCompletedInactiveGrace(
  warnedAt,
  graceDays = INACTIVE_WARNING_GRACE_DAYS,
  now = new Date(),
) {
  if (!warnedAt) return false;
  const warnMs = new Date(warnedAt).getTime();
  if (!Number.isFinite(warnMs)) return false;
  const graceMs = Number(graceDays) * 24 * 60 * 60 * 1000;
  return now.getTime() >= warnMs + graceMs;
}

/**
 * Solo marcar aviso si el envío del email fue OK.
 * @param {{ ok?: boolean } | null | undefined} sendResult
 */
export function shouldMarkInactiveWarning(sendResult) {
  return sendResult?.ok === true;
}

/**
 * Motivo de bloqueo de anonimización (o null si puede seguir).
 * @param {{
 *   isAdminOrInternal?: boolean,
 *   deuda_pendiente?: number|string|null,
 *   saldo_pendiente_transferir?: number|string|null,
 *   credito_disponible?: number|string|null,
 *   hasPendingOrFailedRefund?: boolean,
 *   hasOpenIncidencia?: boolean,
 * }} flags
 * @param {{ ignoreCredito?: boolean }} [opts]
 *   ignoreCredito: true → no bloquear por credito_disponible (borrado iniciado por el usuario).
 *   El job de inactividad no pasa esta opción y sigue bloqueando por crédito.
 * @returns {string|null}
 */
export function getInactiveAnonymizeBlockReason(flags = {}, opts = {}) {
  if (flags.isAdminOrInternal) return "admin_or_internal";
  if (Number(flags.deuda_pendiente) > 0) return "deuda_pendiente";
  if (Number(flags.saldo_pendiente_transferir) > 0) {
    return "saldo_pendiente_transferir";
  }
  if (
    opts.ignoreCredito !== true &&
    Number(flags.credito_disponible) > 0
  ) {
    return "credito_disponible";
  }
  if (flags.hasPendingOrFailedRefund) return "reembolso_pendiente";
  if (flags.hasOpenIncidencia) return "incidencia_abierta";
  return null;
}

/**
 * ¿Una incidencia protege la conversación (abierta o resuelta reciente)?
 * @param {{
 *   estado?: string|null,
 *   resolucion_at?: string|null,
 * }} booking
 * @param {{ months?: number, now?: Date }} [opts]
 */
export function bookingProtectsMessages(
  booking,
  { months = MESSAGE_INCIDENCIA_PROTECT_MONTHS, now = new Date() } = {},
) {
  if (!booking) return false;
  if (booking.estado === "incidencia") return true;
  if (booking.estado !== "incidencia_resuelta") return false;
  if (!booking.resolucion_at) return true; // sin fecha → proteger por precaución
  const resolvedMs = new Date(booking.resolucion_at).getTime();
  if (!Number.isFinite(resolvedMs)) return true;
  const protectMs = Number(months) * 30.44 * 24 * 60 * 60 * 1000;
  return now.getTime() - resolvedMs < protectMs;
}

/**
 * Fecha efectiva para scrub de reports: resolved_at si existe, si no created_at.
 * @param {{ resolved_at?: string|null, created_at?: string|null }} report
 * @returns {string|null}
 */
export function reportEffectiveResolvedAt(report) {
  if (!report) return null;
  if (report.resolved_at) return report.resolved_at;
  return report.created_at || null;
}

/**
 * ¿El report está cerrado (resuelto o desestimado) y es anterior al cutoff?
 * @param {{ estado?: string, resolved_at?: string|null, created_at?: string|null }} report
 * @param {string} cutoffIso
 */
export function isClosedReportEligibleForScrub(report, cutoffIso) {
  if (!report) return false;
  if (report.estado !== "resuelto" && report.estado !== "desestimado") {
    return false;
  }
  const at = reportEffectiveResolvedAt(report);
  if (!at) return false;
  return new Date(at) < new Date(cutoffIso);
}

/**
 * Avanza un cursor lexicográfico (created_at, id) tras un lote no elegible.
 * @param {Array<{ created_at?: string, id?: string }>} rows
 * @returns {{ created_at: string, id: string }|null}
 */
export function nextMessageCursor(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const last = rows[rows.length - 1];
  if (!last?.created_at || !last?.id) return null;
  return { created_at: last.created_at, id: last.id };
}
