import { getServiceStartDateTime } from "@/app/lib/cancelacion-politica";
import {
  getBookingPrecioBase,
  roundMoney,
} from "@/app/lib/ingresos-proveedor";

/** Penalización con ≥ 48 h hasta el inicio. */
export const PENALIZACION_RATE_EARLY = 0.1;
/** Penalización con < 48 h hasta el inicio (o sin fecha de inicio). */
export const PENALIZACION_RATE_LATE = 0.25;
/** Mínimo de indemnización (€), sin superar la base. */
export const PENALIZACION_MIN_EUR = 5;

/**
 * Horas hasta el inicio del servicio (null si no se puede calcular).
 * Niñeras: usa hora real vía getServiceStartDateTime.
 *
 * @param {{
 *   fecha_inicio?: string | null,
 *   hora?: string | null,
 *   vertical?: string | null,
 *   services?: { vertical?: string | null },
 * }} booking
 * @param {string | null | undefined} [verticalOverride]
 * @param {Date} [now]
 */
export function hoursUntilBookingStart(booking, verticalOverride, now = new Date()) {
  const vertical =
    verticalOverride ??
    booking?.vertical ??
    booking?.services?.vertical ??
    null;
  const start = getServiceStartDateTime(
    vertical,
    booking?.fecha_inicio,
    booking?.hora ?? null,
  );
  if (!start) return null;
  return (start.getTime() - now.getTime()) / (1000 * 60 * 60);
}

/**
 * Penalización por cancelación del proveedor.
 * - ≥ 48 h: 10 % de la base
 * - < 48 h o sin fecha/hora de inicio: 25 %
 * - mínimo 5 €, nunca supera la base
 * - parte_cliente = 0 (toda la penalización es de plataforma)
 *
 * @param {object} booking
 * @param {{
 *   vertical?: string | null,
 *   now?: Date,
 * }} [opts]
 */
export function calcularRepartoIndemnizacion(booking, opts = {}) {
  const base_indemnizacion = roundMoney(getBookingPrecioBase(booking));
  const hoursUntil = hoursUntilBookingStart(
    booking,
    opts.vertical,
    opts.now ?? new Date(),
  );

  const rate =
    hoursUntil != null && hoursUntil >= 48
      ? PENALIZACION_RATE_EARLY
      : PENALIZACION_RATE_LATE;

  const bruto = roundMoney(base_indemnizacion * rate);
  const indemnizacion_total = roundMoney(
    Math.min(
      base_indemnizacion,
      Math.max(PENALIZACION_MIN_EUR, bruto),
    ),
  );

  return {
    base_indemnizacion,
    indemnizacion_total,
    parte_cliente: 0,
    parte_plataforma: indemnizacion_total,
    rate,
    hours_until: hoursUntil,
  };
}

/**
 * Formatea el importe de penalización para el diálogo de confirmación.
 * es: "5,00 €" · en: "5.00 €"
 * @param {number} amount
 * @param {string} [lang]
 */
export function formatPenalizacionImporteLabel(amount, lang = "es") {
  const fixed = (Number(amount) || 0).toFixed(2);
  if (lang === "en") return `${fixed} €`;
  return `${fixed.replace(".", ",")} €`;
}
