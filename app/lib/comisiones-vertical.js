/**
 * Comisiones por vertical (única fuente de verdad).
 *
 * Cliente = % sobre precio_base → precio_total.
 * Proveedor = % retenido sobre precio_base → ingreso neto = base × (1 − rate).
 */

export const COMMISSION_BY_VERTICAL = Object.freeze({
  alojamiento: Object.freeze({ client: 0, provider: 0.11 }),
  mascotas: Object.freeze({ client: 0.1, provider: 0.05 }),
  ninos: Object.freeze({ client: 0.11, provider: 0 }),
});

/** @deprecated Solo para lectura de reservas legacy (antes de comisiones por vertical). */
export const LEGACY_CLIENT_COMMISSION_RATE = 0.14;
/** @deprecated Solo para lectura de reservas legacy. */
export const LEGACY_PROVIDER_COMMISSION_RATE = 0.04;

/**
 * @param {string | null | undefined} vertical
 * @returns {"alojamiento" | "mascotas" | "ninos" | null}
 */
export function normalizeCommissionVertical(vertical) {
  if (vertical === "alojamiento" || vertical === "mascotas" || vertical === "ninos") {
    return vertical;
  }
  return null;
}

/**
 * @param {string | null | undefined} vertical
 * @returns {number}
 */
export function getClientCommissionRate(vertical) {
  const key = normalizeCommissionVertical(vertical);
  if (!key) return 0;
  return COMMISSION_BY_VERTICAL[key].client;
}

/**
 * @param {string | null | undefined} vertical
 * @returns {number}
 */
export function getProviderCommissionRate(vertical) {
  const key = normalizeCommissionVertical(vertical);
  if (!key) return 0;
  return COMMISSION_BY_VERTICAL[key].provider;
}

/** Multiplicador cliente: 1 + rate (p. ej. 1.11 para niñeras). */
export function getClientPriceMultiplier(vertical) {
  return 1 + getClientCommissionRate(vertical);
}

/** Factor neto proveedor: 1 − rate. */
export function getProviderPayoutFactor(vertical) {
  return 1 - getProviderCommissionRate(vertical);
}

/**
 * ¿Algún servicio del pedido llevaría comisión de cliente > 0?
 * (para no gastar reserva gratis en pedidos solo alojamiento)
 * @param {Array<string | null | undefined>} verticals
 */
export function orderWouldChargeClientCommission(verticals = []) {
  return verticals.some((v) => getClientCommissionRate(v) > 0);
}

/**
 * ¿Alguna reserva llevaría comisión de proveedor > 0?
 * @param {Array<string | null | undefined>} verticals
 */
export function orderWouldChargeProviderCommission(verticals = []) {
  return verticals.some((v) => getProviderCommissionRate(v) > 0);
}

/**
 * Comisión de cliente en € a partir de base y vertical.
 * @param {number} base
 * @param {string | null | undefined} vertical
 */
export function clientCommissionFromBase(base, vertical) {
  const b = Number(base) || 0;
  const rate = getClientCommissionRate(vertical);
  return Math.round(b * rate * 100) / 100;
}

/**
 * Precio total cliente = base + comisión vertical.
 * @param {number} baseSubtotal
 * @param {string | null | undefined} vertical
 */
export function applyClientPriceForVertical(baseSubtotal, vertical) {
  if (!baseSubtotal) return 0;
  const mult = getClientPriceMultiplier(vertical);
  return Math.round(Number(baseSubtotal) * mult * 100) / 100;
}

/**
 * Inferir tasa de proveedor para una reserva ya guardada sin tocar BD.
 * - Si hay precio_base y precio_total con ratio ≈ 1.14 → legacy 4 %.
 * - Si no, usa la tasa de la vertical (reservas nuevas / 0 % cliente).
 *
 * @param {{
 *   precio_base?: number | string | null,
 *   precio_total?: number | string | null,
 *   cliente_sin_comision?: boolean,
 *   vertical?: string | null,
 * }} booking
 * @param {string | null | undefined} [verticalOverride]
 */
export function resolveProviderCommissionRateForBooking(
  booking,
  verticalOverride,
) {
  const vertical =
    verticalOverride ??
    booking?.vertical ??
    booking?.services?.vertical ??
    null;

  const total = Number(booking?.precio_total);
  let base = Number(booking?.precio_base);
  if (
    (!Number.isFinite(base) || base <= 0) &&
    Number.isFinite(total) &&
    total > 0 &&
    booking?.cliente_sin_comision !== true
  ) {
    // Filas antiguas sin precio_base: asumir legacy 14 % al inferir.
    base = total / (1 + LEGACY_CLIENT_COMMISSION_RATE);
  }

  if (
    Number.isFinite(base) &&
    base > 0 &&
    Number.isFinite(total) &&
    booking?.cliente_sin_comision !== true
  ) {
    const ratio = total / base;
    // Reservas antiguas: cliente siempre 14 %.
    if (Math.abs(ratio - (1 + LEGACY_CLIENT_COMMISSION_RATE)) < 0.015) {
      return LEGACY_PROVIDER_COMMISSION_RATE;
    }
  }

  return getProviderCommissionRate(vertical);
}
