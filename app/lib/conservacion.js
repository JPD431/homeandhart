/**
 * Plazos de conservación RGPD (aceptaciones + antifraude premios).
 * Lógica pura — usable en tests sin Supabase.
 */

export const CONSENT_CONSERVACION_ANIOS = 5;
export const ANTIFRAUDE_PURGA_MESES = 12;

/** Resultados de premio considerados resueltos (concedido / denegado / retirado). */
export const PREMIO_RESULTADOS_RESUELTOS = Object.freeze([
  "concedido",
  "denegado",
  "retirado",
]);

/**
 * Fecha UTC (YYYY-MM-DD) = cierre + 5 años.
 * @param {Date|string|number} [closedAt]
 * @returns {string}
 */
export function computeConsentConservarHasta(closedAt = new Date()) {
  const d = new Date(closedAt);
  if (!Number.isFinite(d.getTime())) {
    throw new Error("closedAt inválido");
  }
  const y = d.getUTCFullYear() + CONSENT_CONSERVACION_ANIOS;
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * ¿La fila de user_consents ya puede purgarse?
 * @param {{ conservar_hasta?: string|null }} row
 * @param {Date} [today]
 */
export function isConsentConservacionExpired(row, today = new Date()) {
  if (!row?.conservar_hasta) return false;
  const hasta = String(row.conservar_hasta).slice(0, 10);
  return hasta < utcDateIso(today);
}

/**
 * @param {Date} today
 * @returns {string} YYYY-MM-DD UTC
 */
export function utcDateIso(today = new Date()) {
  const y = today.getUTCFullYear();
  const m = String(today.getUTCMonth() + 1).padStart(2, "0");
  const d = String(today.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Suma meses en UTC (día clamp al último del mes destino).
 * @param {Date|string|number} date
 * @param {number} months
 * @returns {Date}
 */
export function addMonthsUtc(date, months) {
  const d = new Date(date);
  if (!Number.isFinite(d.getTime())) {
    throw new Error("date inválido");
  }
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const day = d.getUTCDate();
  const target = new Date(Date.UTC(y, m, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  target.setUTCHours(
    d.getUTCHours(),
    d.getUTCMinutes(),
    d.getUTCSeconds(),
    d.getUTCMilliseconds(),
  );
  return target;
}

/**
 * Fecha de resolución de un log de premio, o null si aún pendiente.
 * @param {{
 *   resuelto_at?: string|null,
 *   created_at?: string|null,
 *   resultado?: string|null,
 *   resolucion?: string|null,
 * }} log
 * @returns {Date|null}
 */
export function resolvePremioResolutionAt(log) {
  if (!log || typeof log !== "object") return null;
  if (log.resuelto_at) {
    const r = new Date(log.resuelto_at);
    return Number.isFinite(r.getTime()) ? r : null;
  }
  const resultado = String(log.resultado || "");
  const resolucion = String(log.resolucion || "");
  const final =
    PREMIO_RESULTADOS_RESUELTOS.includes(resultado) ||
    PREMIO_RESULTADOS_RESUELTOS.includes(resolucion);
  if (!final || !log.created_at) return null;
  const c = new Date(log.created_at);
  return Number.isFinite(c.getTime()) ? c : null;
}

/**
 * Ancla antifraude: última resolución de premio del usuario, o created_at de la huella.
 * @param {{
 *   fingerprintCreatedAt: Date|string|number,
 *   premioLogs?: Array<object>,
 * }} input
 * @returns {Date}
 */
export function computeAntifraudeAnchorAt(input) {
  const created = new Date(input.fingerprintCreatedAt);
  if (!Number.isFinite(created.getTime())) {
    throw new Error("fingerprintCreatedAt inválido");
  }
  let latest = null;
  for (const log of input.premioLogs || []) {
    const at = resolvePremioResolutionAt(log);
    if (!at) continue;
    if (!latest || at > latest) latest = at;
  }
  return latest || created;
}

/**
 * ¿Purgar huella? ancla + 12 meses < now
 * @param {Date|string|number} anchorAt
 * @param {Date} [now]
 */
export function shouldPurgeAntifraudeFingerprint(anchorAt, now = new Date()) {
  const anchor = new Date(anchorAt);
  if (!Number.isFinite(anchor.getTime())) return false;
  const cutoff = addMonthsUtc(anchor, ANTIFRAUDE_PURGA_MESES);
  return cutoff.getTime() < now.getTime();
}
