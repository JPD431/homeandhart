/**
 * Desglose de importes para UI/justificante (solo presentación).
 * Reutiliza valores ya calculados; no recalcula comisiones ni Stripe.
 */

import {
  getBookingPrecioBase,
  roundMoney,
} from "@/app/lib/ingresos-proveedor";

/**
 * @param {number} n
 */
export function roundDesglose(n) {
  return roundMoney(Number(n) || 0);
}

/**
 * Construye líneas de desglose a partir de importes ya conocidos.
 *
 * Identidad esperada: servicio + comision − descuento − credito === totalAPagar
 *
 * @param {{
 *   servicio: number,
 *   comision?: number,
 *   descuento?: number,
 *   credito?: number,
 *   totalAPagar?: number,
 * }} input
 */
export function buildPagoDesglose(input = {}) {
  const servicio = roundDesglose(input.servicio);
  const comision = roundDesglose(Math.max(0, input.comision || 0));
  const descuento = roundDesglose(Math.max(0, input.descuento || 0));
  const credito = roundDesglose(Math.max(0, input.credito || 0));
  const expected = roundDesglose(servicio + comision - descuento - credito);
  const totalAPagar =
    input.totalAPagar != null
      ? roundDesglose(Math.max(0, input.totalAPagar))
      : expected;
  const matches = Math.abs(expected - totalAPagar) < 0.005;

  /** @type {Array<{ key: string, amount: number }>} */
  const lines = [{ key: "servicio", amount: servicio }];
  if (comision > 0) {
    lines.push({ key: "comision", amount: comision });
  }
  if (descuento > 0) {
    lines.push({ key: "descuento", amount: -descuento });
  }
  if (credito > 0) {
    lines.push({ key: "credito", amount: -credito });
  }

  return {
    lines,
    servicio,
    comision,
    descuento,
    credito,
    totalAPagar,
    expected,
    matches,
  };
}

/**
 * Desglose desde una fila de booking (campos ya persistidos).
 * Comisión cliente = precio_total − precio_base (no se recalcula con tasas).
 *
 * @param {object|null|undefined} booking
 */
export function buildPagoDesgloseFromBooking(booking) {
  const precioTotal = roundDesglose(booking?.precio_total);
  const servicio = getBookingPrecioBase(booking);
  const comision = roundDesglose(Math.max(0, precioTotal - servicio));
  const descuento = roundDesglose(
    Math.max(0, Number(booking?.descuento_alojamiento_aplicado) || 0),
  );
  const credito = roundDesglose(Math.max(0, Number(booking?.credito_aplicado) || 0));
  const totalAPagar = roundDesglose(
    Math.max(0, precioTotal - credito - descuento),
  );
  return buildPagoDesglose({
    servicio,
    comision,
    descuento,
    credito,
    totalAPagar,
  });
}

/**
 * Etiquetas i18n-agnósticas con fallbacks (justificante / tests).
 * @param {'es'|'en'} [lang]
 */
export function pagoDesgloseLabels(lang = "es") {
  if (lang === "en") {
    return {
      servicio: "Service",
      comision: "Home & Heart fee",
      descuento: "Home & Heart discount",
      credito: "Credit applied",
      totalAPagar: "Total paid",
      ivaNota: "Prices include VAT where applicable.",
      numeroReserva: "Booking number",
      tipoProveedor: "Provider type",
      particular: "Individual",
      profesional: "Professional",
      horas: "Hours",
      modalidadCancelacion: "Cancellation policy",
      fecha: "Date",
      cliente: "Client",
      proveedor: "Provider",
      servicioTitulo: "Service",
      estado: "Status",
      concepto: "Item",
      importe: "Amount",
      justificanteTitulo: "Booking receipt",
      disclaimer:
        "This document is a booking receipt and does not replace a tax invoice.",
      totalPagadoLabel: "Total paid",
      importeDevuelto: "Amount refunded",
      importeRetenido: "Amount retained",
      aCredito: "as Home & Heart credit",
      aTarjeta: "to card",
    };
  }
  return {
    servicio: "Servicio",
    comision: "Comisión Home & Heart",
    descuento: "Descuento Home & Heart",
    credito: "Crédito aplicado",
    totalAPagar: "Total a pagar",
    ivaNota: "Los precios incluyen el IVA cuando corresponda.",
    numeroReserva: "Número de reserva",
    tipoProveedor: "Tipo de proveedor",
    particular: "Particular",
    profesional: "Profesional",
    horas: "Horas",
    modalidadCancelacion: "Modalidad de cancelación",
    fecha: "Fecha",
    cliente: "Cliente",
    proveedor: "Proveedor",
    servicioTitulo: "Servicio",
    estado: "Estado",
    concepto: "Concepto",
    importe: "Importe",
    justificanteTitulo: "Justificante de reserva",
    disclaimer:
      "Este documento es un justificante de la reserva y no sustituye a una factura fiscal.",
    totalPagadoLabel: "Total pagado",
    importeDevuelto: "Importe devuelto",
    importeRetenido: "Importe retenido",
    aCredito: "a crédito Home & Heart",
    aTarjeta: "a tarjeta",
  };
}

/**
 * Formatea YYYY-MM-DD (o ISO) sin timezone.
 * es → dd/mm/aaaa; en → mm/dd/yyyy.
 * @param {unknown} value
 * @param {'es'|'en'|null|undefined} [lang]
 */
export function formatJustificanteDate(value, lang = null) {
  if (value == null || value === "") return "";
  const raw = String(value).trim();
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return raw;
  const [, y, mo, d] = m;
  if (lang === "en") return `${mo}/${d}/${y}`;
  return `${d}/${mo}/${y}`;
}

/**
 * @param {string|null|undefined} policy
 * @param {'es'|'en'} [lang]
 */
export function cancelPolicyJustificanteCopy(policy, lang = "es") {
  const key = String(policy || "").toLowerCase();
  const normalized =
    key === "24h" ? "flexible" : key === "48h" ? "moderada" : key === "7d" ? "estricta" : key;

  if (lang === "en") {
    if (normalized === "flexible") {
      return {
        title: "Flexible cancellation",
        desc: "Free cancellation up to 24h before · 50% refund within the 24h prior · management fee not refunded within ≤7 days",
      };
    }
    if (normalized === "moderada") {
      return {
        title: "Moderate cancellation",
        desc: "Free cancellation up to 3 days before · 50% between 3 days and 24h before · management fee not refunded within ≤7 days",
      };
    }
    if (normalized === "estricta") {
      return {
        title: "Strict cancellation",
        desc: "Free cancellation up to 7 days before · 50% between 7 and 3 days before · management fee not refunded within ≤7 days",
      };
    }
    return null;
  }

  if (normalized === "flexible") {
    return {
      title: "Cancelación flexible",
      desc: "Cancelación gratuita hasta 24h antes · 50% de reembolso dentro de las 24h previas · la comisión de gestión no se devuelve con ≤7 días",
    };
  }
  if (normalized === "moderada") {
    return {
      title: "Cancelación moderada",
      desc: "Cancelación gratuita hasta 3 días antes · 50% entre 3 días y 24h antes · la comisión de gestión no se devuelve con ≤7 días",
    };
  }
  if (normalized === "estricta") {
    return {
      title: "Cancelación estricta",
      desc: "Cancelación gratuita hasta 7 días antes · 50% entre 7 y 3 días antes · la comisión de gestión no se devuelve con ≤7 días",
    };
  }
  return null;
}
