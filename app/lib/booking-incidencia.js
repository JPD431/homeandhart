import { isPlazoIncidenciaPasado } from "@/app/lib/plazo-reserva";

/** Motivo libre de incidencia: obligatorio, máx. 120 caracteres. */
export const MOTIVO_INCIDENCIA_MAX_LEN = 120;

/** Estados en los que cliente o proveedor pueden reportar una incidencia. */
export const ESTADOS_REPORTABLES_INCIDENCIA = new Set([
  "confirmada",
  "en_curso",
  "completada",
]);

export const PLAZO_INCIDENCIA_MSG_ES =
  "El plazo para abrir una incidencia terminó 48 horas después del fin del servicio. Escríbenos a info@homeandheart.es si necesitas ayuda.";

export const PLAZO_INCIDENCIA_MSG_EN =
  "The deadline to open an incident ended 48 hours after the service finished. Write to us at info@homeandheart.es if you need help.";

export function messageForPlazoIncidenciaExpirado(lang = "es") {
  return String(lang).toLowerCase().startsWith("en")
    ? PLAZO_INCIDENCIA_MSG_EN
    : PLAZO_INCIDENCIA_MSG_ES;
}

export function puedeReportarIncidencia(estado) {
  const key = estado === "cancelada_garantia" ? "cancelada" : estado;
  return ESTADOS_REPORTABLES_INCIDENCIA.has(key);
}

/**
 * Normaliza el motivo libre de una incidencia.
 * @param {unknown} motivo
 * @returns {{ ok: true, motivo: string } | { ok: false, error: string, status: number }}
 */
export function normalizeMotivoIncidencia(motivo) {
  if (typeof motivo !== "string") {
    return {
      ok: false,
      error: "Indica el motivo de la incidencia.",
      status: 400,
    };
  }
  const trimmed = motivo.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: "Indica el motivo de la incidencia.",
      status: 400,
    };
  }
  if (trimmed.length > MOTIVO_INCIDENCIA_MAX_LEN) {
    return {
      ok: false,
      error: `El motivo no puede superar ${MOTIVO_INCIDENCIA_MAX_LEN} caracteres.`,
      status: 400,
    };
  }
  return { ok: true, motivo: trimmed };
}

/**
 * Registra incidencia en `reports` y marca la reserva como `incidencia`.
 * Motivo: texto libre (no se exige catálogo). Gravedad: normal (sin auto-suspensión
 * por motivo desconocido); queda en estado pendiente para revisión manual.
 * La suspensión cautelar solo aplica a motivos graves catalogados en reportes de perfil.
 */
export async function registrarIncidenciaReserva(supabaseAdmin, {
  booking,
  service,
  reporterId,
  reporterRol,
  motivo,
  comentario,
  lang = "es",
  nowMs,
}) {
  if (!booking?.id || !service?.proveedor_id || !booking.cliente_id) {
    return { error: "Datos de reserva incompletos", status: 500 };
  }

  if (booking.estado === "incidencia") {
    return {
      error: "Esta reserva ya tiene una incidencia en curso.",
      status: 409,
    };
  }

  if (!puedeReportarIncidencia(booking.estado)) {
    return {
      error: "Solo se puede reportar una incidencia en reservas confirmadas, en curso o completadas.",
      status: 400,
    };
  }

  if (isPlazoIncidenciaPasado(booking, nowMs ?? Date.now())) {
    return {
      error: messageForPlazoIncidenciaExpirado(lang),
      code: "plazo_incidencia_expirado",
      status: 400,
    };
  }

  const { data: pendingReport } = await supabaseAdmin
    .from("reports")
    .select("id")
    .eq("booking_id", booking.id)
    .eq("estado", "pendiente")
    .maybeSingle();

  if (pendingReport) {
    return {
      error: "Ya hay un reporte pendiente para esta reserva.",
      status: 409,
    };
  }

  const motivoNorm = normalizeMotivoIncidencia(motivo);
  if (!motivoNorm.ok) {
    return { error: motivoNorm.error, status: motivoNorm.status };
  }

  const reportedId =
    reporterRol === "cliente" ? service.proveedor_id : booking.cliente_id;
  const motivoFinal = motivoNorm.motivo;
  const descripcion = comentario?.trim() || "";

  if (!descripcion) {
    return {
      error: "Describe el problema antes de enviar.",
      status: 400,
    };
  }

  const { data: insertedReport, error: reportError } = await supabaseAdmin
    .from("reports")
    .insert({
      reporter_id: reporterId,
      reported_id: reportedId,
      booking_id: booking.id,
      tipo: "servicio",
      motivo: motivoFinal,
      descripcion: `Reportado por ${reporterRol}: ${descripcion}`,
      estado: "pendiente",
    })
    .select("id")
    .single();

  if (reportError) {
    return { error: reportError.message, status: 500 };
  }

  const bookingUpdate = { estado: "incidencia" };
  if (reporterRol === "cliente") {
    bookingUpdate.confirmacion_cliente = "problema";
    bookingUpdate.comentario_problema = descripcion || null;
    bookingUpdate.confirmado_at = new Date().toISOString();
  }

  const { error: updateError } = await supabaseAdmin
    .from("bookings")
    .update(bookingUpdate)
    .eq("id", booking.id);

  if (updateError) {
    return { error: updateError.message, status: 500 };
  }

  return {
    success: true,
    reporterRol,
    motivoFinal,
    descripcion,
    report_id: insertedReport?.id,
    reported_id: reportedId,
  };
}
