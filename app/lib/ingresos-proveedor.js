import {
  LEGACY_CLIENT_COMMISSION_RATE,
  LEGACY_PROVIDER_COMMISSION_RATE,
  getClientPriceMultiplier,
  getProviderPayoutFactor,
  resolveProviderCommissionRateForBooking,
} from "@/app/lib/comisiones-vertical";

/** @deprecated Usar getProviderCommissionRate(vertical) / resolveProviderCommissionRateForBooking. */
export const HOST_COMMISSION_RATE = LEGACY_PROVIDER_COMMISSION_RATE;

/** @deprecated Usar getProviderPayoutFactor(vertical). */
export const HOST_PAYOUT_FACTOR = 1 - LEGACY_PROVIDER_COMMISSION_RATE;

export function roundMoney(amount) {
  return Math.round(Number(amount) * 100) / 100;
}

/**
 * Base del proveedor a partir del precio cobrado al cliente (precio_total).
 * Sin vertical → asume multiplicador legacy 1.14 (filas antiguas).
 * @param {number|string} precioTotal
 * @param {string | null | undefined} [vertical]
 */
export function getPrecioBaseProveedor(precioTotal, vertical) {
  const total = Number(precioTotal) || 0;
  if (vertical != null && vertical !== "") {
    const mult = getClientPriceMultiplier(vertical);
    if (mult > 0) return total / mult;
  }
  return total / (1 + LEGACY_CLIENT_COMMISSION_RATE);
}

/**
 * Base canónica de una reserva (precio_base si existe; inferencia para filas antiguas).
 * @param {{
 *   precio_base?: number|null,
 *   precio_total?: number|string,
 *   cliente_sin_comision?: boolean,
 *   vertical?: string | null,
 *   services?: { vertical?: string | null },
 * }} booking
 * @param {string | null | undefined} [verticalOverride]
 */
export function getBookingPrecioBase(booking, verticalOverride) {
  if (booking?.precio_base != null && booking.precio_base !== "") {
    return roundMoney(Number(booking.precio_base));
  }

  const total = Number(booking?.precio_total) || 0;
  if (booking?.cliente_sin_comision === true) {
    return roundMoney(total);
  }

  const vertical =
    verticalOverride ??
    booking?.vertical ??
    booking?.services?.vertical ??
    null;

  return roundMoney(getPrecioBaseProveedor(total, vertical));
}

/**
 * Ingreso neto del proveedor a partir de un booking.
 * @param {{
 *   precio_base?: number|null,
 *   precio_total?: number|string,
 *   cliente_sin_comision?: boolean,
 *   proveedor_sin_comision?: boolean,
 *   vertical?: string | null,
 *   services?: { vertical?: string | null },
 * }} booking
 * @param {{ sinComisionProveedor?: boolean, vertical?: string | null }} [options]
 */
export function getIngresoProveedorFromBooking(
  booking,
  { sinComisionProveedor, vertical } = {},
) {
  const base = getBookingPrecioBase(booking, vertical);
  const sinComision =
    sinComisionProveedor !== undefined
      ? sinComisionProveedor
      : booking?.proveedor_sin_comision === true;

  const rate = resolveProviderCommissionRateForBooking(booking, vertical);
  return roundMoney(
    getIngresoProveedorDesdeBase(base, { sinComision, providerRate: rate }),
  );
}

/**
 * Ingreso neto del proveedor para una reserva (precio_total de un booking).
 * @param {number|string} precioTotal Precio pagado por el cliente (con comisión cliente).
 * @param {{ sinComision?: boolean, vertical?: string | null }} [options]
 */
export function getIngresoProveedor(
  precioTotal,
  { sinComision = false, vertical = null } = {},
) {
  const base = getPrecioBaseProveedor(precioTotal, vertical);
  if (sinComision) return roundMoney(base);
  const factor = vertical
    ? getProviderPayoutFactor(vertical)
    : HOST_PAYOUT_FACTOR;
  return roundMoney(base * factor);
}

/**
 * Bruto a transferir a partir de una base ya acumulada.
 * @param {number} base
 * @param {{ sinComision?: boolean, vertical?: string | null, providerRate?: number }} [options]
 */
export function getIngresoProveedorDesdeBase(
  base,
  { sinComision = false, vertical = null, providerRate } = {},
) {
  const b = Number(base) || 0;
  if (sinComision) return b;
  if (typeof providerRate === "number") {
    return b * (1 - providerRate);
  }
  if (vertical) {
    return b * getProviderPayoutFactor(vertical);
  }
  return b * HOST_PAYOUT_FACTOR;
}

export {
  resolveProviderCommissionRateForBooking,
  getProviderPayoutFactor,
} from "@/app/lib/comisiones-vertical";
