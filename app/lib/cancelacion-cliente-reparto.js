import { roundMoney } from "@/app/lib/ingresos-proveedor";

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
 * Reembolso al cliente + reparto plataforma/proveedor al cancelar el cliente.
 *
 * - > 7 días: reembolso = pct × (base + comisión)
 * - ≤ 7 días: reembolso = pct × base (comisión no se devuelve)
 * - Comisión no devuelta → 100 % plataforma
 * - Sobre base × (1 − pct) → reparto actual plataforma/proveedor
 *
 * @param {{
 *   precio_base?: number|string|null,
 *   precio_total?: number|string|null,
 *   pct?: number,
 *   hoursUntilStart?: number|null,
 *   credito_aplicado?: number|string|null,
 * }} opts
 */
export function calcularCancelacionCliente(opts = {}) {
  const base = roundMoney(Number(opts.precio_base) || 0);
  const total = roundMoney(Number(opts.precio_total) || 0);
  const comision_cliente = roundMoney(Math.max(0, total - base));
  const refundPct = Math.min(100, Math.max(0, Number(opts.pct) || 0));
  const creditoAplicado = roundMoney(Number(opts.credito_aplicado) || 0);

  const retain_full_commission =
    shouldRetainClientCommission(opts.hoursUntilStart) && comision_cliente > 0;

  const refundPool = retain_full_commission ? base : roundMoney(base + comision_cliente);
  let reembolso_bruto = roundMoney((refundPool * refundPct) / 100);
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
  if (total > 0 && creditoAplicado > 0 && reembolso_bruto > 0) {
    reembolso_credito = roundMoney(reembolso_bruto * (creditoAplicado / total));
    if (reembolso_credito > creditoAplicado) {
      reembolso_credito = creditoAplicado;
    }
  }
  if (reembolso_credito > reembolso_bruto) {
    reembolso_credito = reembolso_bruto;
  }
  const reembolso_tarjeta = roundMoney(reembolso_bruto - reembolso_credito);

  return {
    pct: refundPct,
    precio_base: base,
    precio_total: total,
    comision_cliente,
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
