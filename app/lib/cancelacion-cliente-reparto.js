import {
  getBookingPrecioBase,
  roundMoney,
} from "@/app/lib/ingresos-proveedor";
import { getClientCommissionRate } from "@/app/lib/comisiones-vertical";

/** Comisión plataforma máxima sobre la base no reembolsada (pct = 0). */
export const CANCEL_CLIENT_PLATFORM_RATE_MAX = 0.18;

/** Umbral: a ≤ 168 h del inicio, la comisión de cliente no se reembolsa. */
export const CLIENT_COMMISSION_REFUND_HOURS = 168;

/**
 * Reparto de una cantidad no reembolsada de la BASE entre plataforma y proveedor.
 * Misma tasa que históricamente: max 18 % × fracción no reembolsada.
 *
 * @param {number|string} basePrecio precio_base de la reserva (sin comisión cliente)
 * @param {number} pct Porcentaje reembolsado al cliente (0–100)
 */
export function calcularRepartoCancelacionCliente(basePrecio, pct) {
  const base = Number(basePrecio) || 0;
  const refundPct = Math.min(100, Math.max(0, Number(pct) || 0));
  const fraccionNoReembolsada = 1 - refundPct / 100;

  const no_reembolsado = roundMoney(base * fraccionNoReembolsada);
  const tasa_plataforma = roundMoney(
    CANCEL_CLIENT_PLATFORM_RATE_MAX * fraccionNoReembolsada,
  );
  const comision_plataforma = roundMoney(no_reembolsado * tasa_plataforma);
  const parte_proveedor = roundMoney(no_reembolsado - comision_plataforma);

  return {
    no_reembolsado,
    comision_plataforma,
    parte_proveedor,
    tasa_plataforma,
  };
}

/**
 * ¿Retener íntegra la comisión de cliente? (≤ 7 días / 168 h, o sin fecha).
 * @param {number | null | undefined} hoursUntilStart
 */
export function shouldRetainClientCommission(hoursUntilStart) {
  if (hoursUntilStart == null || !Number.isFinite(Number(hoursUntilStart))) {
    return true;
  }
  return Number(hoursUntilStart) <= CLIENT_COMMISSION_REFUND_HOURS;
}

/**
 * Comisión de cliente (€) para decidir si mostrar el aviso de no devolución.
 * Si la tasa es 0 (alojamiento / sin comisión) → 0, sin inventar comisión legacy.
 *
 * @param {object | null | undefined} booking
 * @param {string | null | undefined} [verticalOverride]
 */
export function getClientCommissionForCancelAviso(booking, verticalOverride) {
  if (!booking) return 0;
  if (booking.cliente_sin_comision === true) return 0;

  const total = roundMoney(Number(booking.precio_total) || 0);
  if (total <= 0) return 0;

  let rate = null;
  if (
    booking.tasa_comision_cliente != null &&
    booking.tasa_comision_cliente !== ""
  ) {
    rate = Number(booking.tasa_comision_cliente);
    if (!Number.isFinite(rate) || rate <= 0) return 0;
  } else {
    const vertical =
      verticalOverride ??
      booking.vertical ??
      booking.services?.vertical ??
      null;
    rate = getClientCommissionRate(vertical);
    if (!rate || rate <= 0) return 0;
  }

  if (booking.precio_base != null && booking.precio_base !== "") {
    return roundMoney(Math.max(0, total - Number(booking.precio_base)));
  }

  const mult = 1 + rate;
  return roundMoney(Math.max(0, total - total / mult));
}

/**
 * ¿Mostrar «la comisión de gestión no se devuelve…»?
 * Solo si hay comisión cliente > 0 y faltan ≤ 7 días (168 h).
 *
 * @param {{
 *   comision_cliente?: number|string|null,
 *   hoursUntilStart?: number|null,
 *   booking?: object|null,
 *   vertical?: string|null,
 * }} opts
 */
export function shouldShowComisionGestionNoDevueltaAviso(opts = {}) {
  // Si hay booking, usar su comisión real (tasa 0 / alojamiento → no aviso).
  // Si no, confiar en comision_cliente numérico (p. ej. preview de checkout).
  const comision =
    opts.booking != null
      ? getClientCommissionForCancelAviso(opts.booking, opts.vertical)
      : Number(opts.comision_cliente) || 0;
  if (!(comision > 0)) return false;
  return shouldRetainClientCommission(opts.hoursUntilStart);
}

/** Sufijos i18n de la modalidad de cancelación (checkout) sobre comisión no devuelta. */
const CANCEL_POLICY_COMISION_CLAUSE_RE =
  /\s*[·•]\s*(?:la comisión de gestión no se devuelve con ≤7 días|management fee not refunded within ≤7 days)\s*$/i;

/**
 * Descripción de modalidad de cancelación en checkout:
 * quita la frase de comisión si la comisión del cliente es 0
 * (alojamiento, reserva sin comisión, etc.).
 *
 * @param {string | null | undefined} description
 * @param {{
 *   comision_cliente?: number|string|null,
 *   vertical?: string|null,
 *   clienteSinComision?: boolean,
 * }} [opts]
 */
export function cancelPolicyDescriptionForCheckout(description, opts = {}) {
  const text = typeof description === "string" ? description.trim() : "";
  if (!text) return text;

  let comisionMayorQueCero = false;
  if (opts.comision_cliente != null && opts.comision_cliente !== "") {
    comisionMayorQueCero = Number(opts.comision_cliente) > 0;
  } else if (opts.clienteSinComision === true) {
    comisionMayorQueCero = false;
  } else {
    comisionMayorQueCero = getClientCommissionRate(opts.vertical) > 0;
  }

  if (comisionMayorQueCero) return text;
  return text.replace(CANCEL_POLICY_COMISION_CLAUSE_RE, "").trim();
}

/**
 * Lo que pagó realmente el cliente (tarjeta + crédito). El descuento 5 €
 * alojamiento lo asume Home&Heart: no forma parte del pagado ni del reembolso.
 *
 * @param {{
 *   precio_total?: number|string|null,
 *   credito_aplicado?: number|string|null,
 *   descuento_alojamiento_aplicado?: number|string|null,
 * }} opts
 */
export function getClientePagadoEnReserva(opts = {}) {
  const precio_total = roundMoney(Number(opts.precio_total) || 0);
  const credito_aplicado = roundMoney(
    Math.max(0, Number(opts.credito_aplicado) || 0),
  );
  const descuento_alojamiento_aplicado = roundMoney(
    Math.max(0, Number(opts.descuento_alojamiento_aplicado) || 0),
  );
  const pagado = roundMoney(
    Math.max(0, precio_total - descuento_alojamiento_aplicado),
  );
  const credito = roundMoney(Math.min(credito_aplicado, pagado));
  const importe_tarjeta = roundMoney(Math.max(0, pagado - credito));
  return {
    precio_total,
    credito_aplicado: credito,
    descuento_alojamiento_aplicado,
    pagado,
    importe_tarjeta,
  };
}

/**
 * Reembolso al cliente + reparto plataforma/proveedor al cancelar el cliente.
 *
 * - > 7 días: reembolso = pct × (base + comisión)
 * - ≤ 7 días: reembolso = pct × base (comisión no se devuelve)
 * - Comisión no devuelta → 100 % plataforma
 * - Sobre base × (1 − pct) → reparto actual plataforma/proveedor
 * - Descuento alojamiento (H&H): reduce el tope de lo reembolsable al cliente
 *   (nunca se intenta devolver más de lo cobrado en tarjeta + crédito)
 *
 * @param {{
 *   precio_base?: number|string|null,
 *   precio_total?: number|string|null,
 *   pct?: number,
 *   hoursUntilStart?: number|null,
 *   credito_aplicado?: number|string|null,
 *   descuento_alojamiento_aplicado?: number|string|null,
 * }} opts
 */
export function calcularCancelacionCliente(opts = {}) {
  const base = roundMoney(Number(opts.precio_base) || 0);
  const total = roundMoney(Number(opts.precio_total) || 0);
  const comision_cliente = roundMoney(Math.max(0, total - base));
  const refundPct = Math.min(100, Math.max(0, Number(opts.pct) || 0));
  const pagadoInfo = getClientePagadoEnReserva(opts);
  const creditoAplicado = pagadoInfo.credito_aplicado;
  const descuentoAplicado = pagadoInfo.descuento_alojamiento_aplicado;
  const pagadoCliente = pagadoInfo.pagado;
  const importeTarjeta = pagadoInfo.importe_tarjeta;

  const retain_full_commission =
    shouldRetainClientCommission(opts.hoursUntilStart) && comision_cliente > 0;

  const refundPool = retain_full_commission ? base : roundMoney(base + comision_cliente);
  let reembolso_bruto = roundMoney((refundPool * refundPct) / 100);
  // Tope: lo que el cliente pagó (total − descuento H&H), nunca el listado bruto.
  if (reembolso_bruto > pagadoCliente) reembolso_bruto = pagadoCliente;
  if (reembolso_bruto > total) reembolso_bruto = total;

  const comision_no_devuelta = retain_full_commission
    ? comision_cliente
    : roundMoney(comision_cliente * (1 - refundPct / 100));

  const repartoBase = calcularRepartoCancelacionCliente(base, refundPct);
  const comision_plataforma = roundMoney(
    repartoBase.comision_plataforma + comision_no_devuelta,
  );
  const parte_proveedor = repartoBase.parte_proveedor;

  let reembolso_credito = 0;
  if (pagadoCliente > 0 && creditoAplicado > 0 && reembolso_bruto > 0) {
    reembolso_credito = roundMoney(
      reembolso_bruto * (creditoAplicado / pagadoCliente),
    );
    if (reembolso_credito > creditoAplicado) {
      reembolso_credito = creditoAplicado;
    }
  }
  if (reembolso_credito > reembolso_bruto) {
    reembolso_credito = reembolso_bruto;
  }
  let reembolso_tarjeta = roundMoney(reembolso_bruto - reembolso_credito);
  if (reembolso_tarjeta > importeTarjeta) {
    reembolso_tarjeta = importeTarjeta;
    reembolso_bruto = roundMoney(reembolso_tarjeta + reembolso_credito);
  }

  return {
    pct: refundPct,
    precio_base: base,
    precio_total: total,
    comision_cliente,
    descuento_alojamiento_aplicado: descuentoAplicado,
    pagado_cliente: pagadoCliente,
    importe_tarjeta: importeTarjeta,
    retain_full_commission,
    reembolso_bruto,
    reembolso_tarjeta,
    reembolso_credito,
    comision_no_devuelta,
    base_no_reembolsada: repartoBase.no_reembolsado,
    comision_plataforma_sobre_base: repartoBase.comision_plataforma,
    comision_plataforma,
    parte_proveedor,
    tasa_plataforma: repartoBase.tasa_plataforma,
  };
}

/**
 * Preview de cancelación cliente desde un booking (historial / detalle).
 * Incluye siempre crédito y descuento alojamiento para alinear confirm(),
 * email y checkout.
 *
 * @param {object} booking
 * @param {{
 *   pct: number,
 *   hoursUntilStart?: number|null,
 *   vertical?: string|null,
 * }} opts
 */
export function previewCancelacionClienteDesdeBooking(booking, opts = {}) {
  const vertical =
    opts.vertical ??
    booking?.vertical ??
    booking?.services?.vertical ??
    null;
  return calcularCancelacionCliente({
    precio_base: getBookingPrecioBase(booking, vertical),
    precio_total: booking?.precio_total,
    pct: opts.pct,
    hoursUntilStart: opts.hoursUntilStart,
    credito_aplicado: booking?.credito_aplicado,
    descuento_alojamiento_aplicado: booking?.descuento_alojamiento_aplicado,
  });
}
