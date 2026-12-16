/** Helpers compartidos para historial, detalle y dashboard de reserva. */

import {
  getBookingPrecioBase,
  resolveStoredClientCommissionRate,
  roundMoney,
} from "@/app/lib/ingresos-proveedor";
import {
  daysBetween as pricingDaysBetween,
  getEstanciaUnit,
} from "@/app/lib/pricing-reserva";
import { puedeReportarIncidencia } from "@/app/lib/booking-incidencia";
import {
  getClientCommissionForCancelAviso,
  shouldRetainClientCommission,
} from "@/app/lib/cancelacion-cliente-reparto";
import { hoursUntilBookingStart } from "@/app/lib/penalizacion-cancel-proveedor";

/**
 * Catálogo central de estados: etiqueta humana, color y significado.
 * `actions*` = ids de acciones posibles (la UI decide botones concretos).
 */
const BOOKING_STATUS_CATALOG = {
  pendiente: {
    label: "Pendiente de confirmación",
    bg: "#fef3c7",
    color: "#92400e",
    descriptionCliente:
      "El proveedor aún no ha respondido. Puedes esperar o cancelar la reserva.",
    descriptionProveedor:
      "Tienes una solicitud nueva. Acéptala o recházala para que el cliente sepa qué hacer.",
    actionsCliente: ["ver_detalle", "cancelar", "mensaje"],
    actionsProveedor: ["ver_detalle", "aceptar", "rechazar", "mensaje"],
  },
  confirmada: {
    label: "Confirmada",
    bg: "#e8f0fb",
    color: "#1d4f91",
    descriptionCliente:
      "Tu reserva está confirmada. Cuando termine el servicio, podrás confirmarlo o reportar un problema.",
    descriptionProveedor:
      "Reserva aceptada. Coordina con el cliente; si no puedes cumplirla, cancélala cuanto antes.",
    actionsCliente: [
      "ver_detalle",
      "cancelar",
      "completar",
      "reportar_incidencia",
      "mensaje",
      "contacto",
    ],
    actionsProveedor: [
      "ver_detalle",
      "cancelar",
      "reportar_incidencia",
      "mensaje",
      "contacto",
    ],
  },
  en_curso: {
    label: "Servicio en curso",
    bg: "#fef3c7",
    color: "#92400e",
    descriptionCliente:
      "El servicio está en curso. Cuando termine, podrás confirmarlo o se completará automáticamente.",
    descriptionProveedor:
      "El servicio está en curso. Al finalizar, el cliente puede confirmarlo o se completará solo.",
    actionsCliente: [
      "ver_detalle",
      "completar",
      "reportar_incidencia",
      "mensaje",
      "contacto",
    ],
    actionsProveedor: [
      "ver_detalle",
      "reportar_incidencia",
      "mensaje",
      "contacto",
    ],
  },
  completada: {
    label: "Completada",
    bg: "#e6f4f0",
    color: "#0e7a5c",
    descriptionCliente:
      "Servicio finalizado. Puedes descargar el justificante de reserva, dejar una reseña o reportar un problema si algo falló.",
    descriptionProveedor:
      "Servicio completado. Tu pago ya está liberado. Lo enviaremos a tu cuenta bancaria: el primer cobro puede tardar entre 7 y 14 días; los siguientes, unos 3 días hábiles. Puedes ver tus cobros en Ver estadísticas, dentro de tu panel de proveedor.",
    actionsCliente: [
      "ver_detalle",
      "factura",
      "reseña",
      "reportar_incidencia",
      "mensaje",
      "contacto",
    ],
    actionsProveedor: [
      "ver_detalle",
      "reportar_incidencia",
      "mensaje",
      "contacto",
    ],
  },
  cancelada: {
    label: "Cancelada",
    bg: "#fee2e2",
    color: "#dc2626",
    descriptionCliente:
      "Esta reserva fue cancelada. Si aplica, verás el reembolso o crédito en el detalle.",
    descriptionProveedor:
      "Esta reserva fue cancelada. Las fechas quedan liberadas.",
    actionsCliente: ["ver_detalle", "buscar"],
    actionsProveedor: ["ver_detalle"],
  },
  cancelada_garantia: {
    label: "Cancelada (garantía)",
    bg: "#fee2e2",
    color: "#dc2626",
    descriptionCliente:
      "Cancelada bajo la garantía Home&Heart. Revisa el detalle por el reembolso o crédito.",
    descriptionProveedor:
      "Cancelada bajo la garantía Home&Heart. Las fechas quedan liberadas.",
    actionsCliente: ["ver_detalle", "buscar"],
    actionsProveedor: ["ver_detalle"],
  },
  cancelada_proveedor: {
    label: "Cancelada por el proveedor",
    bg: "#fee2e2",
    color: "#dc2626",
    descriptionCliente:
      "El proveedor canceló la reserva. Recuperas el 100 % de lo que pagaste (tarjeta y crédito Home&Heart, incluidos los gastos de gestión). Busca otra opción o contacta con soporte si lo necesitas.",
    descriptionProveedor:
      "Cancelaste esta reserva. El cliente recupera el 100 % (tarjeta y crédito). La penalización se descuenta de tus próximos pagos.",
    labelProveedor: "Cancelada por ti",
    actionsCliente: ["ver_detalle", "buscar"],
    actionsProveedor: ["ver_detalle"],
  },
  incidencia: {
    label: "Incidencia",
    bg: "#fee2e2",
    color: "#b91c1c",
    descriptionCliente:
      "Hay un problema reportado. Nuestro equipo lo está revisando; te contactaremos pronto.",
    descriptionProveedor:
      "Hay una incidencia abierta. El pago queda retenido hasta que el equipo la resuelva.",
    actionsCliente: ["ver_detalle", "mensaje"],
    actionsProveedor: ["ver_detalle", "mensaje"],
  },
  incidencia_resuelta: {
    label: "Incidencia resuelta",
    bg: "#f3f4f6",
    color: "#4b5563",
    descriptionCliente:
      "La incidencia ya fue resuelta por el equipo. Revisa el detalle si necesitas más información.",
    descriptionProveedor:
      "La incidencia ya fue resuelta. Revisa el detalle para el resultado del caso.",
    actionsCliente: ["ver_detalle"],
    actionsProveedor: ["ver_detalle"],
  },
  rechazada: {
    label: "Rechazada",
    bg: "#f3f4f6",
    color: "#6b7280",
    descriptionCliente:
      "El proveedor no pudo aceptar esta reserva. Puedes buscar alternativas.",
    descriptionProveedor: "Rechazaste esta solicitud. El pago del cliente se liberó.",
    actionsCliente: ["ver_detalle", "buscar"],
    actionsProveedor: ["ver_detalle"],
  },
  /** Display-only: estado BD sigue siendo «rechazada» + resolucion_tipo. */
  caducada: {
    label: "Caducada",
    bg: "#f3f4f6",
    color: "#6b7280",
    descriptionCliente:
      "El proveedor no respondió a tiempo. No se te ha cobrado nada; puedes buscar otro proveedor.",
    descriptionProveedor:
      "Esta solicitud caducó por falta de respuesta. El pago del cliente se liberó.",
    actionsCliente: ["ver_detalle", "buscar"],
    actionsProveedor: ["ver_detalle"],
  },
};

/** Valor de bookings.resolucion_tipo cuando el cron caduca una pendiente. */
export const RESOLUCION_EXPIRADA_SIN_RESPUESTA = "expirada_sin_respuesta";

/** @deprecated Prefer getBookingStatusMeta — mantenido por compatibilidad. */
export const BOOKING_STATUS_STYLES = Object.fromEntries(
  Object.entries(BOOKING_STATUS_CATALOG).map(([key, meta]) => [
    key,
    { bg: meta.bg, color: meta.color, label: meta.label },
  ]),
);

/**
 * Meta de estado para UI: label + color + descripción + acciones.
 * @param {string | { estado?: string, status?: string } | null | undefined} estadoOrBooking
 * @param {{ role?: 'cliente' | 'proveedor' }} [options]
 */
export function getBookingStatusMeta(estadoOrBooking, { role = "cliente" } = {}) {
  const isObj =
    typeof estadoOrBooking === "object" && estadoOrBooking != null;
  const raw = isObj
    ? (estadoOrBooking.estado ?? estadoOrBooking.status)
    : estadoOrBooking;
  let key = raw || "pendiente";
  if (
    key === "rechazada" &&
    isObj &&
    estadoOrBooking.resolucion_tipo === RESOLUCION_EXPIRADA_SIN_RESPUESTA
  ) {
    key = "caducada";
  }
  const entry = BOOKING_STATUS_CATALOG[key] || {
    label: key.replace(/_/g, " "),
    bg: "#f3f4f6",
    color: "#6b7280",
    descriptionCliente: "Estado de la reserva.",
    descriptionProveedor: "Estado de la reserva.",
    actionsCliente: ["ver_detalle"],
    actionsProveedor: ["ver_detalle"],
  };

  const isProveedor = role === "proveedor";
  const label =
    isProveedor && entry.labelProveedor ? entry.labelProveedor : entry.label;
  const description = isProveedor
    ? entry.descriptionProveedor
    : entry.descriptionCliente;
  let actions = [
    ...(isProveedor ? entry.actionsProveedor : entry.actionsCliente),
  ];

  // Solo ofrecer reportar si el estado lo permite (fuente de verdad server-side).
  if (
    actions.includes("reportar_incidencia") &&
    !puedeReportarIncidencia(key)
  ) {
    actions = actions.filter((a) => a !== "reportar_incidencia");
  }

  return {
    key,
    label,
    bg: entry.bg,
    color: entry.color,
    description,
    actions,
    canReportIncidencia: actions.includes("reportar_incidencia"),
  };
}

export const BOOKING_VERTICAL_META = {
  alojamiento: {
    label: "Alojamiento",
    color: "#1d4f91",
    gradient: "linear-gradient(135deg, #1d4f91, #2a6bb5)",
  },
  ninos: {
    label: "Niñera",
    color: "#0e7a5c",
    gradient: "linear-gradient(135deg, #0e7a5c, #1a9d75)",
  },
  mascotas: {
    label: "Mascotas",
    color: "#c47d1a",
    gradient: "linear-gradient(135deg, #c47d1a, #e09a2e)",
  },
};

export const BOOKING_MONTH_NAMES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

export function getBookingEstado(booking) {
  const estado = booking?.estado ?? booking?.status;
  if (estado === "cancelada_garantia") return "cancelada";
  return estado;
}

/** Estados en los que el proveedor ve cobro estimado / cobrado en tarjetas. */
const PROVEEDOR_IMPORTE_ESTADOS = new Set([
  "pendiente",
  "confirmada",
  "completada",
]);

/**
 * ¿Mostrar "Cobras (estimado)" / "Cobrado" en la tarjeta del proveedor?
 * Canceladas (cliente o proveedor) y el resto de estados → no.
 */
export function shouldShowProveedorImporteReserva(booking) {
  return PROVEEDOR_IMPORTE_ESTADOS.has(getBookingEstado(booking));
}

/** Estados que cuentan como cancelados en filtros de historial. */
export function isCanceladoEstado(estado) {
  return (
    estado === "cancelada" ||
    estado === "cancelada_proveedor" ||
    estado === "cancelada_garantia"
  );
}

/**
 * ¿Mostrar bloque "Tu ingreso" / "Recibes" en el detalle de reserva (proveedor)?
 * En canceladas no: ni estimado ni badge sin comisión.
 */
export function shouldShowProveedorIngresoDetalle(booking) {
  const estado = getBookingEstado(booking);
  if (!estado || isCanceladoEstado(estado)) return false;
  if (estado === "cancelada_proveedor") return false;
  return true;
}

/**
 * Importe de gastos de gestión de una reserva ya creada (€).
 * @param {object | null | undefined} booking
 */
export function getClientGestionAmount(booking) {
  if (!booking) return 0;
  const base = getBookingPrecioBase(booking);
  const clientRate = resolveStoredClientCommissionRate(booking);
  return roundMoney(base * clientRate);
}

/**
 * Formatea el importe de gestión para leyendas (es: 1,26 € / en: 1.26 €).
 * @param {number} amount
 * @param {string} [lang]
 */
export function formatGestionAmountLabel(amount, lang = "es") {
  const n = Number(amount) || 0;
  const fixed = n.toFixed(2);
  if (lang === "en") return `${fixed} €`;
  return `${fixed.replace(".", ",")} €`;
}

/**
 * Texto de leyenda de gastos de gestión según el importe total del pedido/reserva.
 * @param {number} gestionAmount
 * @param {string} [lang]
 * @returns {{ kind: "incluidos" | "sin_gestion", amount: number, text: string }}
 */
export function formatClientGestionFootnote(gestionAmount, lang = "es") {
  const amount = roundMoney(Number(gestionAmount) || 0);
  if (amount <= 0) {
    return {
      kind: "sin_gestion",
      amount: 0,
      text:
        lang === "en" ? "No management fees" : "Sin gastos de gestión",
    };
  }
  const formatted = formatGestionAmountLabel(amount, lang);
  return {
    kind: "incluidos",
    amount,
    text:
      lang === "en"
        ? `Management fees included: ${formatted}`
        : `Gastos de gestión incluidos: ${formatted}`,
  };
}

/**
 * Precio de cara al cliente: total (+ crédito si aplica), sin desglosar servicio/gestión.
 * `base` / `gestion` siguen disponibles para cálculos internos o vista proveedor.
 * @param {object} booking
 * @param {{ lang?: string }} [opts]
 * @returns {{
 *   base: number,
 *   gestion: number,
 *   subtotal: number,
 *   credito: number,
 *   total: number,
 *   sinGestion: boolean,
 *   lines: Array<{ label: string, amount: number, muted?: boolean }>,
 *   footnote: { kind: "incluidos" | "sin_gestion", amount: number, text: string } | null,
 * }}
 */
export function getClientPriceBreakdown(booking, { lang = "es" } = {}) {
  const base = getBookingPrecioBase(booking);
  const total = roundMoney(Number(booking?.precio_total) || 0);
  const credito = roundMoney(Number(booking?.credito_aplicado) || 0);
  const descuento = roundMoney(
    Math.max(0, Number(booking?.descuento_alojamiento_aplicado) || 0),
  );
  // Comisión = diferencia persistida (no se recalcula con tasas).
  const gestion = roundMoney(Math.max(0, total - base));
  const sinGestion = gestion <= 0;
  const footnote = {
    kind: "iva",
    amount: 0,
    text:
      lang === "en"
        ? "Prices include VAT where applicable."
        : "Los precios incluyen el IVA cuando corresponda.",
  };

  const servicioLabel = lang === "en" ? "Service" : "Servicio";
  const comisionLabel =
    lang === "en" ? "Home & Heart fee" : "Comisión Home & Heart";
  const descuentoLabel =
    lang === "en" ? "Home & Heart discount" : "Descuento Home & Heart";
  const creditoLabel =
    lang === "en" ? "Credit applied" : "Crédito aplicado";

  /** @type {Array<{ label: string, amount: number, muted?: boolean }>} */
  const lines = [{ label: servicioLabel, amount: base }];
  if (gestion > 0) {
    lines.push({ label: comisionLabel, amount: gestion });
  }
  if (descuento > 0) {
    lines.push({ label: descuentoLabel, amount: -descuento });
  }
  if (credito > 0) {
    lines.push({ label: creditoLabel, amount: -credito });
  }

  const aPagar = roundMoney(Math.max(0, total - credito - descuento));

  return {
    base,
    gestion,
    subtotal: total,
    credito,
    descuento,
    total: aPagar,
    sinGestion,
    lines,
    footnote,
  };
}

export function getLugarServicioLabel(lugarServicio, { viewer = "cliente" } = {}) {
  if (lugarServicio === "casa_proveedor") {
    return viewer === "proveedor"
      ? "En tu domicilio / establecimiento"
      : "En casa del profesional";
  }
  if (lugarServicio === "casa_cliente") {
    return viewer === "proveedor"
      ? "En domicilio del cliente"
      : "En tu casa";
  }
  return null;
}

export function formatBookingPrice(precio) {
  if (precio == null || precio === "") return "—";
  return `${Number(precio).toFixed(2)}€`;
}

/**
 * Leyenda de precio para la vista del cliente (detalle, checkout, emails).
 * - comisión 0 (vertical o reserva gratis) → "Sin gastos de gestión"
 * - comisión > 0 → "Gastos de gestión incluidos: X,XX €"
 *
 * @param {object | null | undefined} booking
 * @param {{ lang?: string }} [opts]
 * @returns {{ kind: "incluidos" | "sin_gestion", amount: number, text: string } | null}
 */
export function getClientPriceFootnote(booking, { lang = "es" } = {}) {
  if (!booking) return null;
  return formatClientGestionFootnote(getClientGestionAmount(booking), lang);
}

export function formatBookingDateShort(dateStr) {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  return `${d} ${BOOKING_MONTH_NAMES[m - 1]?.slice(0, 3) ?? ""}`;
}

export function getBookingDurationLabel(booking, vertical) {
  if (vertical === "ninos" && booking.duracion_horas) {
    return `${booking.duracion_horas}h`;
  }
  if (vertical === "alojamiento" || vertical === "mascotas") {
    const count = pricingDaysBetween(
      booking.fecha_inicio,
      booking.fecha_fin || booking.fecha_inicio,
    );
    if (count > 0) {
      const unit = getEstanciaUnit(
        vertical,
        count,
        booking.modalidad_cobro ?? null,
      );
      return `${count} ${unit}`;
    }
  }
  return null;
}

export function getBookingDateRangeLabel(booking) {
  if (!booking.fecha_inicio) return "—";
  const start = formatBookingDateShort(booking.fecha_inicio);
  const end =
    booking.fecha_fin && booking.fecha_fin !== booking.fecha_inicio
      ? formatBookingDateShort(booking.fecha_fin)
      : null;
  if (booking.hora) return `${start} · ${booking.hora}`;
  return end ? `${start} – ${end}` : start;
}

/**
 * ¿Se retuvo la comisión de cliente al cancelar?
 * No aplica si la comisión cliente de la reserva es 0 €.
 */
export function wasClientCommissionRetainedOnCancel(booking) {
  const comision = getClientCommissionForCancelAviso(booking);
  if (comision <= 0) return false;
  if (booking?.reembolso_cliente_total == null) return false;

  // Si conocemos la antelación al cancelar, exige ≤ 7 días.
  // cancelado_at puede faltar en filas antiguas → seguir con comparación de importes.
  if (booking.cancelado_at && (booking.fecha_inicio || booking.hora)) {
    const hoursAtCancel = hoursUntilBookingStart(
      booking,
      booking.services?.vertical,
      new Date(booking.cancelado_at),
    );
    if (
      hoursAtCancel != null &&
      !shouldRetainClientCommission(hoursAtCancel)
    ) {
      return false;
    }
  }

  const total = Number(booking?.precio_total) || 0;
  const pct = Number(booking.reembolso_cliente_pct) || 0;
  const expectedFullPool = roundMoney((total * pct) / 100);
  const actual = roundMoney(Number(booking.reembolso_cliente_total) || 0);
  return actual + 0.005 < expectedFullPool;
}

export function getCancelRefundBreakdown(booking) {
  const estado = getBookingEstado(booking);
  if (estado !== "cancelada" && estado !== "cancelada_proveedor") return null;
  if (booking.reembolso_cliente_total == null) return null;

  const precioTotal = Number(booking.precio_total) || 0;
  const descuento = Math.max(
    0,
    Number(booking.descuento_alojamiento_aplicado) || 0,
  );
  const pagadoCliente = Math.max(0, precioTotal - descuento);
  const reembolsoTotal = Number(booking.reembolso_cliente_total) || 0;
  const reembolsoPct = Number(booking.reembolso_cliente_pct) || 0;
  const reembolsoCredito = Number(booking.reembolso_cliente_credito) || 0;
  const reembolsoTarjeta = Math.max(0, reembolsoTotal - reembolsoCredito);
  const retenido = Math.max(0, pagadoCliente - reembolsoTotal);
  const pendiente =
    booking.reembolso_estado === "pendiente" ||
    booking.reembolso_estado === "fallido";

  return {
    pagado: pagadoCliente,
    importeFinal: retenido,
    retenido,
    descuentoAlojamiento: descuento,
    reembolsoTotal,
    reembolsoPct,
    reembolsoCredito,
    reembolsoTarjeta,
    comisionRetenida: wasClientCommissionRetainedOnCancel(booking),
    reembolsoPendiente: pendiente,
    reembolsoEstado: booking.reembolso_estado || null,
  };
}

export function canShowProviderContact(estado) {
  return ["confirmada", "en_curso", "completada"].includes(estado);
}

export function getBookingMonthKey(booking) {
  const dateStr = booking.fecha_inicio || booking.created_at?.slice(0, 10);
  if (!dateStr) return "sin-fecha";
  const [y, m] = dateStr.split("-");
  return `${y}-${m}`;
}

export function getBookingMonthLabel(key) {
  if (key === "sin-fecha") return "SIN FECHA";
  const [y, m] = key.split("-").map(Number);
  return `${BOOKING_MONTH_NAMES[m - 1]?.toUpperCase() ?? ""} ${y}`;
}
