/**
 * Helpers puros de retención (testables, sin server-only).
 */

import { getBookingEffectiveEndDate } from "@/app/lib/plazo-reserva";
import {
  INACTIVE_WARNING_GRACE_DAYS,
  MESSAGE_INCIDENCIA_PROTECT_MONTHS,
} from "@/app/lib/retention-policy";

/** Estados de reserva que bloquean el borrado de mensajes del chat. */
export const MESSAGE_ACTIVE_BOOKING_STATES = Object.freeze([
  "pendiente",
  "confirmada",
  "en_curso",
]);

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

/**
 * Fin de la Reserva para retención de mensajes (política §6).
 * Preferencia: completada_at → fin efectivo del servicio (fecha_fin / fecha_inicio).
 * @param {{
 *   completada_at?: string|null,
 *   fecha_fin?: string|null,
 *   fecha_inicio?: string|null,
 * }} booking
 * @returns {string|null} ISO
 */
export function bookingRetentionEndIso(booking) {
  if (!booking) return null;
  if (booking.completada_at) {
    const ms = new Date(booking.completada_at).getTime();
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  const day = getBookingEffectiveEndDate(booking);
  if (!day) return null;
  const endMs = Date.parse(`${day}T23:59:59.999Z`);
  if (!Number.isFinite(endMs)) return null;
  return new Date(endMs).toISOString();
}

/**
 * Máxima fecha de finalización entre reservas conjuntas (no activas).
 * @param {Array<object>} bookings
 * @returns {string|null}
 */
export function maxJointBookingEndIso(bookings = []) {
  let max = null;
  for (const b of bookings) {
    if (!b) continue;
    if (MESSAGE_ACTIVE_BOOKING_STATES.includes(b.estado)) continue;
    const end = bookingRetentionEndIso(b);
    if (!end) continue;
    if (!max || new Date(end) > new Date(max)) max = end;
  }
  return max;
}

/**
 * Elegibilidad de anonimizar mensajes de una conversación.
 * - Con reserva ligada (par cliente/proveedor): 12 meses desde fin de Reserva.
 * - Sin reserva: fallback por antigüedad.
 * En TODOS los modos: la conversación no debe tener actividad posterior al
 * cutoff (último mensaje &lt; cutoff). Cada mensaje candidato debe cumplir
 * además created_at &lt; cutoff (lo aplica el job).
 *
 * @param {{
 *   hasActiveBooking?: boolean,
 *   incidenciaProtects?: boolean,
 *   jointBookings?: object[],
 *   lastMessageAt?: string|null,
 *   cutoffIso: string,
 * }} input
 * @returns {{
 *   eligible: boolean,
 *   mode: "booking_end"|"message_age_fallback"|"protected"|"none",
 *   reason?: string,
 *   booking_end?: string|null,
 * }}
 */
export function conversationMessageRetentionDecision(input) {
  const cutoffIso = input?.cutoffIso;
  if (!cutoffIso) {
    return { eligible: false, mode: "none", reason: "no_cutoff" };
  }
  if (input.hasActiveBooking || input.incidenciaProtects) {
    return { eligible: false, mode: "protected", reason: "protected" };
  }

  const last = input.lastMessageAt;
  const noRecentActivity =
    Boolean(last) && new Date(last) < new Date(cutoffIso);

  const joints = Array.isArray(input.jointBookings) ? input.jointBookings : [];
  if (joints.length > 0) {
    const bookingEnd = maxJointBookingEndIso(joints);
    if (!bookingEnd) {
      return {
        eligible: false,
        mode: "booking_end",
        reason: "no_end_date",
        booking_end: null,
      };
    }
    if (new Date(bookingEnd) >= new Date(cutoffIso)) {
      return {
        eligible: false,
        mode: "booking_end",
        reason: "booking_not_old_enough",
        booking_end: bookingEnd,
      };
    }
    if (!noRecentActivity) {
      return {
        eligible: false,
        mode: "booking_end",
        reason: "recent_activity",
        booking_end: bookingEnd,
      };
    }
    return {
      eligible: true,
      mode: "booking_end",
      booking_end: bookingEnd,
    };
  }

  if (noRecentActivity) {
    return { eligible: true, mode: "message_age_fallback" };
  }
  return {
    eligible: false,
    mode: "message_age_fallback",
    reason: "messages_recent_or_missing",
  };
}

/**
 * ¿Textos de incidencia de reserva elegibles para scrub?
 * Solo incidencia_resuelta con resolucion_at anterior al cutoff.
 * @param {{ estado?: string, resolucion_at?: string|null }} booking
 * @param {string} cutoffIso
 */
export function isBookingIncidenciaTextEligibleForScrub(booking, cutoffIso) {
  if (!booking || booking.estado !== "incidencia_resuelta") return false;
  if (!booking.resolucion_at || !cutoffIso) return false;
  return new Date(booking.resolucion_at) < new Date(cutoffIso);
}
