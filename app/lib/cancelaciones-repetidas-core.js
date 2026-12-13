export const CANCELACIONES_VENTANA_MESES = 12;
export const SUSPENSION_CANCELACIONES_DIAS = 7;

/**
 * ¿Suspensión por cancelaciones aún vigente?
 * - Desde profiles_public: usa booleano `suspendido_cancelaciones` (sin fecha).
 * - Desde profiles / service role: puede usar `suspension_cancelaciones_hasta`.
 * @param {{
 *   suspendido_cancelaciones?: boolean | null,
 *   suspension_cancelaciones_hasta?: string | null,
 * } | null | undefined} perfil
 * @param {Date} [now]
 */
export function isSuspendidoPorCancelaciones(perfil, now = new Date()) {
  if (!perfil) return false;
  // Vista pública: solo booleano (sin fecha de sanción).
  if (perfil.suspendido_cancelaciones === true) return true;
  // profiles / service role: fecha completa.
  const raw = perfil.suspension_cancelaciones_hasta;
  if (!raw) return false;
  const until = new Date(raw);
  if (Number.isNaN(until.getTime())) return false;
  return until.getTime() > now.getTime();
}

/** Inicio de la ventana móvil (UTC) de N meses hacia atrás. */
export function ventanaCancelacionesDesde(
  now = new Date(),
  months = CANCELACIONES_VENTANA_MESES,
) {
  const d = new Date(now.getTime());
  d.setUTCMonth(d.getUTCMonth() - months);
  return d;
}

/**
 * Clasifica la enésima cancelación en la ventana (count ya incluye la actual).
 * @param {number} countInWindow
 */
export function classifyCancelacionRepetida(countInWindow) {
  const n = Math.max(0, Number(countInWindow) || 0);
  if (n <= 1) return { ordinal: n || 1, action: "none" };
  if (n === 2) return { ordinal: 2, action: "block_dates_and_warn" };
  if (n === 3) return { ordinal: 3, action: "suspend_7d" };
  return { ordinal: n, action: "flag_admin" };
}

/**
 * Fechas YYYY-MM-DD inclusivas entre inicio y fin.
 */
export function expandFechasReserva(fechaInicio, fechaFin) {
  const start = normalizeYmd(fechaInicio);
  const end = normalizeYmd(fechaFin || fechaInicio);
  if (!start) return [];
  const last = end && end >= start ? end : start;
  const out = [];
  let cur = start;
  while (cur <= last) {
    out.push(cur);
    cur = addOneDayYmd(cur);
  }
  return out;
}

function normalizeYmd(raw) {
  if (!raw) return null;
  const s = String(raw).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  return s;
}

function addOneDayYmd(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}
