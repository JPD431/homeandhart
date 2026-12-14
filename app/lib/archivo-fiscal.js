/**
 * Archivo fiscal (7 años) — helpers alineados con
 * delete_account_anonymize / retention job.
 * Sin server-only: testable.
 */

export const ARCHIVO_FISCAL_MOTIVOS = Object.freeze([
  "borrado_usuario",
  "inactividad",
]);

/** Años de conservación fiscal. */
export const ARCHIVO_FISCAL_ANIOS = 7;

/**
 * ¿Debe crearse fila en archivo_fiscal?
 * Solo si hubo dinero (reserva con pago o stripe_account_id).
 * @param {{
 *   stripe_account_id?: string|null,
 *   hadPaidBooking?: boolean,
 * }} input
 */
export function shouldCreateArchivoFiscal(input = {}) {
  const stripe = String(input.stripe_account_id || "").trim();
  if (stripe) return true;
  return input.hadPaidBooking === true;
}

/**
 * ¿Una reserva cuenta como "con pago" para archivo fiscal?
 * @param {{
 *   payment_intent_id?: string|null,
 *   pago_liberado_at?: string|null,
 *   importe_transferido?: number|string|null,
 * }} booking
 */
export function bookingCountsAsPaid(booking) {
  if (!booking) return false;
  if (String(booking.payment_intent_id || "").trim()) return true;
  if (booking.pago_liberado_at) return true;
  if (Number(booking.importe_transferido) > 0) return true;
  return false;
}

/**
 * @param {string} [motivo]
 * @returns {'borrado_usuario'|'inactividad'}
 */
export function normalizeArchivoFiscalMotivo(motivo) {
  const m = String(motivo || "").trim();
  if (m === "inactividad") return "inactividad";
  return "borrado_usuario";
}

/**
 * conservar_hasta = archivado_at (UTC date) + 7 años.
 * @param {Date|string} [archivadoAt]
 * @returns {string} YYYY-MM-DD
 */
export function computeConservarHasta(archivadoAt = new Date()) {
  const d = new Date(archivadoAt);
  if (!Number.isFinite(d.getTime())) {
    throw new Error("archivadoAt inválido");
  }
  const y = d.getUTCFullYear() + ARCHIVO_FISCAL_ANIOS;
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * ¿La fila de archivo_fiscal ya puede purgarse?
 * @param {{ conservar_hasta?: string|null }} row
 * @param {Date} [today]
 */
export function isArchivoFiscalExpired(row, today = new Date()) {
  if (!row?.conservar_hasta) return false;
  const hasta = String(row.conservar_hasta).slice(0, 10);
  const y = today.getUTCFullYear();
  const m = String(today.getUTCMonth() + 1).padStart(2, "0");
  const d = String(today.getUTCDate()).padStart(2, "0");
  const todayIso = `${y}-${m}-${d}`;
  return hasta < todayIso;
}
