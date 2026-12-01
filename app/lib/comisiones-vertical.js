/**
 * Comisiones por vertical (única fuente de verdad para reservas NUEVAS).
 *
 * Cliente = % sobre precio_base → precio_total.
 * Proveedor = % retenido sobre precio_base → ingreso neto = base × (1 − rate).
 *
 * Reservas ya creadas: leer bookings.tasa_comision_cliente / tasa_comision_proveedor.
 */

export const COMMISSION_BY_VERTICAL = Object.freeze({
  alojamiento: Object.freeze({ client: 0, provider: 0.11 }),
  mascotas: Object.freeze({ client: 0.1, provider: 0.05 }),
  ninos: Object.freeze({ client: 0.11, provider: 0 }),
});

/** Fallback si las columnas están null (no debería tras backfill). */
export const LEGACY_CLIENT_COMMISSION_RATE = 0.14;
/** Fallback si las columnas están null. */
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
 * Tasas a persistir al crear una reserva.
 * Si se aplica reserva gratis (sin comisión), la tasa guardada es 0.
 * @param {{
 *   vertical?: string | null,
 *   clienteSinComision?: boolean,
 *   proveedorSinComision?: boolean,
 * }} opts
 */
export function ratesForNewBooking(opts = {}) {
  const vertical = opts.vertical;
  const clienteSinComision = opts.clienteSinComision === true;
  const proveedorSinComision = opts.proveedorSinComision === true;
  return {
    tasa_comision_cliente: clienteSinComision
      ? 0
      : getClientCommissionRate(vertical),
    tasa_comision_proveedor: proveedorSinComision
      ? 0
      : getProviderCommissionRate(vertical),
  };
}

function parseStoredRate(value, fallback) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Tasa de comisión cliente de una reserva ya creada.
 * Null → legacy 0.14 (o 0 si cliente_sin_comision).
 * @param {{
 *   tasa_comision_cliente?: number | string | null,
 *   cliente_sin_comision?: boolean,
 * } | null | undefined} booking
 */
export function resolveStoredClientCommissionRate(booking) {
  if (!booking) return LEGACY_CLIENT_COMMISSION_RATE;
  if (
    booking.tasa_comision_cliente == null ||
    booking.tasa_comision_cliente === ""
  ) {
    return booking.cliente_sin_comision === true
      ? 0
      : LEGACY_CLIENT_COMMISSION_RATE;
  }
  return parseStoredRate(
    booking.tasa_comision_cliente,
    LEGACY_CLIENT_COMMISSION_RATE,
  );
}

/**
 * Tasa de comisión proveedor de una reserva ya creada.
 * Null → legacy 0.04. Si proveedor_sin_comision → 0.
 * @param {{
 *   tasa_comision_proveedor?: number | string | null,
 *   proveedor_sin_comision?: boolean,
 * } | null | undefined} booking
 * @param {{ ignoreProveedorSinComisionFlag?: boolean }} [opts]
 */
export function resolveStoredProviderCommissionRate(booking, opts = {}) {
  if (!booking) return LEGACY_PROVIDER_COMMISSION_RATE;
  if (
    opts.ignoreProveedorSinComisionFlag !== true &&
    booking.proveedor_sin_comision === true
  ) {
    return 0;
  }
  if (
    booking.tasa_comision_proveedor == null ||
    booking.tasa_comision_proveedor === ""
  ) {
    return LEGACY_PROVIDER_COMMISSION_RATE;
  }
  return parseStoredRate(
    booking.tasa_comision_proveedor,
    LEGACY_PROVIDER_COMMISSION_RATE,
  );
}

/**
 * @deprecated Usar resolveStoredProviderCommissionRate.
 * Mantiene el nombre por compat de imports.
 */
export function resolveProviderCommissionRateForBooking(booking, _vertical) {
  return resolveStoredProviderCommissionRate(booking);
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
 * Comisión de cliente en € a partir de base y vertical (reservas nuevas).
 * @param {number} base
 * @param {string | null | undefined} vertical
 */
export function clientCommissionFromBase(base, vertical) {
  const b = Number(base) || 0;
  const rate = getClientCommissionRate(vertical);
  return Math.round(b * rate * 100) / 100;
}
