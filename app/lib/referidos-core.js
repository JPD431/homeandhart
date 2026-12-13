import { isCanceladoEstado } from "@/app/lib/booking-display";

/** Importe mínimo cobrado por Stripe (€) para premiar. */
export const REFERIDO_MIN_PAGO_EUR = 40;
/** Plazo de incidencias tras el fin del servicio (horas). */
export const REFERIDO_INCIDENCIA_HORAS = 72;
/** Máximo de premios concedidos por referidor en 12 meses. */
export const REFERIDO_TOPE_ANUAL = 8;
/** Meses de la ventana del tope. */
export const REFERIDO_TOPE_VENTANA_MESES = 12;

/** Alfabeto sin 0/O/1/I/L. */
export const CODIGO_REFERIDO_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export const MOTIVO_TOPE_ANUAL = "tope_anual";
export const MOTIVO_WAITING_72H = "waiting_72h";
export const MOTIVO_IMPORTE_INSUFICIENTE = "importe_insuficiente";
export const MOTIVO_REEMBOLSADA = "reembolsada";
export const MOTIVO_CANCELADA = "cancelada";
export const MOTIVO_AUTO_DEAL = "auto_deal";
export const MOTIVO_SAME_FAMILIA = "same_familia";
export const MOTIVO_CONCEDIDO = "concedido";

/**
 * @deprecated El código ya no depende del nombre; se mantiene por compat de imports.
 */
export function normalizeNombreForCodigo(value) {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z]/g, "")
    .toUpperCase()
    .slice(0, 6)
    .padEnd(6, "X");
}

/**
 * Código no adivinable: HH- + 8 chars del alfabeto seguro.
 * Funciona en Node y en el navegador. Los códigos antiguos siguen válidos.
 */
export function generateCodigoReferido(_nombre) {
  const alphabet = CODIGO_REFERIDO_ALPHABET;
  let suffix = "";
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.getRandomValues === "function"
  ) {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < 8; i++) {
      suffix += alphabet[bytes[i] % alphabet.length];
    }
  } else {
    for (let i = 0; i < 8; i++) {
      suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
  }
  return `HH-${suffix}`;
}

export function isCodigoReferidoFormatoNuevo(codigo) {
  if (typeof codigo !== "string") return false;
  const re = new RegExp(`^HH-[${CODIGO_REFERIDO_ALPHABET}]{8}$`);
  return re.test(codigo);
}

export function buildReferralLink(codigo) {
  return `https://homeandheart.es/registro?ref=${encodeURIComponent(codigo)}`;
}

/** Fin efectivo YYYY-MM-DD (fecha_fin o fecha_inicio). */
export function getReferidoBookingEndDate(booking) {
  const fin =
    typeof booking?.fecha_fin === "string" && booking.fecha_fin.trim()
      ? booking.fecha_fin.trim().slice(0, 10)
      : null;
  if (fin) return fin;
  const inicio =
    typeof booking?.fecha_inicio === "string" && booking.fecha_inicio.trim()
      ? booking.fecha_inicio.trim().slice(0, 10)
      : null;
  return inicio || null;
}

/**
 * ¿Han pasado `hours` desde medianoche UTC del fin efectivo?
 * @param {number} [nowMs]
 */
export function referidoEndElapsedAfterHours(
  booking,
  hours,
  nowMs = Date.now(),
) {
  const end = getReferidoBookingEndDate(booking);
  if (!end) return false;
  const startMs = Date.parse(`${end}T00:00:00.000Z`);
  if (!Number.isFinite(startMs)) return false;
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  return now >= startMs + hours * 60 * 60 * 1000;
}

/**
 * Importe cobrado por Stripe de la línea (precio_total − crédito).
 */
export function stripePaidEur(booking) {
  const total = Number(booking?.precio_total);
  if (!Number.isFinite(total)) return 0;
  const credito = Number(booking?.credito_aplicado) || 0;
  const paid = total - credito;
  if (!Number.isFinite(paid) || paid <= 0) return 0;
  return Math.round(paid * 100) / 100;
}

export function bookingEstaReembolsada(booking) {
  const estado = booking?.reembolso_estado;
  if (estado === "completado" || estado === "pendiente") return true;
  const tarjeta = Number(booking?.reembolso_cliente_total);
  if (Number.isFinite(tarjeta) && tarjeta > 0) return true;
  const credito = Number(booking?.reembolso_cliente_credito);
  if (Number.isFinite(credito) && credito > 0) return true;
  return false;
}

/**
 * Evalúa elegibilidad de una reserva para premio (sin tocar DB).
 * @param {object} booking
 * @param {{ now?: Date | number }} [opts]
 */
export function evaluateReferidoBookingEligibility(booking, opts = {}) {
  if (!booking) {
    return { ok: false, reason: "booking_missing", permanent: true };
  }

  if (isCanceladoEstado(booking.estado) || booking.estado === "rechazada") {
    return { ok: false, reason: MOTIVO_CANCELADA, permanent: true };
  }

  if (booking.estado !== "completada") {
    return { ok: false, reason: "not_completed", permanent: false };
  }

  if (bookingEstaReembolsada(booking)) {
    return { ok: false, reason: MOTIVO_REEMBOLSADA, permanent: true };
  }

  const paid = stripePaidEur(booking);
  if (paid < REFERIDO_MIN_PAGO_EUR) {
    return {
      ok: false,
      reason: MOTIVO_IMPORTE_INSUFICIENTE,
      permanent: true,
      paid,
    };
  }

  const nowMs =
    opts.now instanceof Date
      ? opts.now.getTime()
      : typeof opts.now === "number"
        ? opts.now
        : Date.now();

  if (
    !referidoEndElapsedAfterHours(booking, REFERIDO_INCIDENCIA_HORAS, nowMs)
  ) {
    return {
      ok: false,
      reason: MOTIVO_WAITING_72H,
      permanent: false,
      endDate: getReferidoBookingEndDate(booking),
    };
  }

  return { ok: true, paid };
}

/**
 * Inicio de la ventana de 12 meses (UTC).
 * @param {Date | number} [now]
 */
export function ventanaTopeReferidosDesde(now = Date.now()) {
  const d = now instanceof Date ? new Date(now.getTime()) : new Date(now);
  d.setUTCMonth(d.getUTCMonth() - REFERIDO_TOPE_VENTANA_MESES);
  return d.toISOString();
}
