/**
 * Plazo legal único tras el fin del día de servicio.
 * Cierre de incidencias y auto-liberación del pago = mismo instante.
 * Módulo puro (sin server-only): usable en cliente y servidor.
 */

/** Horas de plazo tras acabar el día de fin del servicio. */
export const PLAZO_UNICO_HORAS = 48;

/**
 * Derivada histórica: medianoche UTC del día de fin + (24 h hasta acabar el día + 48 h).
 * Preferir getPlazoIncidenciaHasta / isPlazoIncidenciaPasado.
 */
export const CRON_COMPLETE_AFTER_HOURS = 24 + PLAZO_UNICO_HORAS;

/**
 * Fin efectivo del servicio: fecha_fin, o fecha_inicio si no hay fecha_fin (niñera).
 * @param {{ fecha_fin?: string | null, fecha_inicio?: string | null }} booking
 * @returns {string | null} YYYY-MM-DD
 */
export function getBookingEffectiveEndDate(booking) {
  const fin =
    typeof booking?.fecha_fin === "string" && booking.fecha_fin.trim()
      ? booking.fecha_fin.trim().slice(0, 10)
      : null;
  if (fin) return fin;
  const inicio =
    typeof booking?.fecha_inicio === "string" && booking.fecha_inicio.trim()
      ? booking.fecha_inicio.trim().slice(0, 10)
      : null;
  return inicio || null;
}

/**
 * Instantáneo de cierre de incidencias / auto-liberación del pago (UTC).
 * = 00:00 UTC del día siguiente al fin efectivo + PLAZO_UNICO_HORAS (48).
 * Equivale a medianoche UTC del día de fin + 72 h (comportamiento histórico del cron).
 *
 * @param {{ fecha_fin?: string | null, fecha_inicio?: string | null }} booking
 * @returns {Date | null}
 */
export function getPlazoIncidenciaHasta(booking) {
  const end = getBookingEffectiveEndDate(booking);
  if (!end) return null;
  const endDayStartMs = Date.parse(`${end}T00:00:00.000Z`);
  if (!Number.isFinite(endDayStartMs)) return null;
  const nextDayStartMs = endDayStartMs + 24 * 60 * 60 * 1000;
  return new Date(nextDayStartMs + PLAZO_UNICO_HORAS * 60 * 60 * 1000);
}

/**
 * ¿Ya pasó el plazo único de incidencias / auto-liberación?
 * @param {{ fecha_fin?: string | null, fecha_inicio?: string | null }} booking
 * @param {number} [nowMs]
 */
export function isPlazoIncidenciaPasado(booking, nowMs = Date.now()) {
  const hasta = getPlazoIncidenciaHasta(booking);
  if (!hasta) return false;
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  return now >= hasta.getTime();
}

/**
 * Instantánea UTC en la que el fin efectivo + `hours` ya ha pasado.
 * Usa medianoche UTC del día de fin + hours.
 * @param {number} [nowMs]
 * @deprecated Preferir isPlazoIncidenciaPasado para el plazo único de 48 h.
 */
export function effectiveEndElapsedAfterHours(
  booking,
  hours,
  nowMs = Date.now(),
) {
  const end = getBookingEffectiveEndDate(booking);
  if (!end) return false;
  const startMs = Date.parse(`${end}T00:00:00.000Z`);
  if (!Number.isFinite(startMs)) return false;
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  return now >= startMs + hours * 60 * 60 * 1000;
}
