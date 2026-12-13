import "server-only";

import { resolveSupportNotificationEmail } from "@/app/lib/cert-sexuales-caducidad";
import { sendPlatformEmail } from "@/app/lib/send-platform-email";
import {
  SUSPENSION_CANCELACIONES_DIAS,
  classifyCancelacionRepetida,
  expandFechasReserva,
  isSuspendidoPorCancelaciones,
  ventanaCancelacionesDesde,
} from "@/app/lib/cancelaciones-repetidas-core";

export {
  CANCELACIONES_VENTANA_MESES,
  SUSPENSION_CANCELACIONES_DIAS,
  classifyCancelacionRepetida,
  expandFechasReserva,
  isSuspendidoPorCancelaciones,
  ventanaCancelacionesDesde,
} from "@/app/lib/cancelaciones-repetidas-core";

export const EMAIL_TIPO_2 = "proveedor_cancelacion_2_aviso";
export const EMAIL_TIPO_3_PROVEEDOR = "proveedor_cancelacion_3_suspension";
export const EMAIL_TIPO_3_SOPORTE = "soporte_cancelacion_3_suspension";
export const EMAIL_TIPO_4_SOPORTE = "soporte_cancelacion_4_revision";

const TIPO_BLOQUEO = "bloqueo_manual";

/**
 * Cuenta cancelaciones de proveedor no exentas en los últimos 12 meses.
 * Fuente: tabla cancelaciones (no profiles.cancelaciones_proveedor_count).
 */
export async function countCancelacionesProveedorEnVentana(
  supabaseAdmin,
  proveedorId,
  { now = new Date() } = {},
) {
  if (!proveedorId || !supabaseAdmin) return 0;
  const since = ventanaCancelacionesDesde(now).toISOString();
  const { count, error } = await supabaseAdmin
    .from("cancelaciones")
    .select("id", { count: "exact", head: true })
    .eq("usuario_id", proveedorId)
    .eq("rol_cancelador", "proveedor")
    .eq("exenta", false)
    .gte("created_at", since);

  if (error) {
    console.error(
      "[cancelaciones-repetidas] Error contando:",
      error.message,
      { proveedorId },
    );
    return 0;
  }
  return count ?? 0;
}

async function alreadySentEmail(supabaseAdmin, userId, tipo, bookingId) {
  if (!userId || !bookingId) return false;
  const { data } = await supabaseAdmin
    .from("email_logs")
    .select("id")
    .eq("user_id", userId)
    .eq("tipo", tipo)
    .eq("booking_id", bookingId)
    .maybeSingle();
  return Boolean(data);
}

async function logEmailSent(supabaseAdmin, userId, tipo, bookingId) {
  if (!userId || !bookingId) return;
  const { error } = await supabaseAdmin.from("email_logs").insert({
    user_id: userId,
    tipo,
    booking_id: bookingId,
  });
  if (error && error.code !== "23505") {
    console.error("[cancelaciones-repetidas] email_logs:", error.message, {
      tipo,
      bookingId,
    });
  }
}

/**
 * Bloquea fechas de la reserva cancelada (tipo bloqueo_manual) en ese servicio.
 * Idempotente: si ya hay bloqueo/solape, no falla el flujo.
 */
export async function bloquearFechasReservaCancelada(
  supabaseAdmin,
  { serviceId, fechaInicio, fechaFin },
) {
  if (!supabaseAdmin || !serviceId) {
    return { ok: false, blocked: [] };
  }
  const fechas = expandFechasReserva(fechaInicio, fechaFin);
  if (fechas.length === 0) return { ok: true, blocked: [] };

  const blocked = [];
  for (const fecha of fechas) {
    const { error } = await supabaseAdmin.from("disponibilidad").insert({
      service_id: serviceId,
      fecha_inicio: fecha,
      fecha_fin: fecha,
      booking_id: null,
      tipo: TIPO_BLOQUEO,
    });
    if (!error) {
      blocked.push(fecha);
      continue;
    }
    const msg = error.message || "";
    if (
      error.code === "23P01" ||
      error.code === "23505" ||
      /overlap|exclusion|no_overlap|conflict/i.test(msg)
    ) {
      blocked.push(fecha);
      continue;
    }
    console.error(
      "[cancelaciones-repetidas] Error bloqueando fecha:",
      error.message,
      { serviceId, fecha },
    );
  }
  return { ok: true, blocked };
}

function addDaysIso(now, days) {
  const d = new Date(now.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

/**
 * Aplica consecuencias de la enésima cancelación (2ª / 3ª / 4ª+).
 * Idempotente por booking_id vía email_logs (y bloqueos reintentables).
 */
export async function aplicarConsecuenciasCancelacionProveedor(
  supabaseAdmin,
  {
    proveedorId,
    bookingId,
    serviceId,
    fechaInicio,
    fechaFin,
    now = new Date(),
  },
) {
  const result = {
    count: 0,
    action: "none",
    ordinal: 0,
    fechas_bloqueadas: [],
    suspension_hasta: null,
    emails: [],
  };

  if (!supabaseAdmin || !proveedorId || !bookingId) return result;

  const count = await countCancelacionesProveedorEnVentana(
    supabaseAdmin,
    proveedorId,
    { now },
  );
  const classified = classifyCancelacionRepetida(count);
  result.count = count;
  result.ordinal = classified.ordinal;
  result.action = classified.action;

  if (classified.action === "none") return result;

  if (classified.action === "block_dates_and_warn") {
    const block = await bloquearFechasReservaCancelada(supabaseAdmin, {
      serviceId,
      fechaInicio,
      fechaFin,
    });
    result.fechas_bloqueadas = block.blocked;

    if (!(await alreadySentEmail(supabaseAdmin, proveedorId, EMAIL_TIPO_2, bookingId))) {
      const mail = await sendPlatformEmail({
        tipo: "proveedor_cancelacion_2_aviso",
        user_id: proveedorId,
        booking_id: bookingId,
      });
      if (mail.ok) {
        await logEmailSent(supabaseAdmin, proveedorId, EMAIL_TIPO_2, bookingId);
        result.emails.push(EMAIL_TIPO_2);
      }
    }
    return result;
  }

  if (classified.action === "suspend_7d") {
    const until = addDaysIso(now, SUSPENSION_CANCELACIONES_DIAS);
    const already = await alreadySentEmail(
      supabaseAdmin,
      proveedorId,
      EMAIL_TIPO_3_PROVEEDOR,
      bookingId,
    );

    if (!already) {
      const { data: profile } = await supabaseAdmin
        .from("profiles")
        .select("suspension_cancelaciones_hasta")
        .eq("id", proveedorId)
        .maybeSingle();

      const currentUntil = profile?.suspension_cancelaciones_hasta
        ? new Date(profile.suspension_cancelaciones_hasta)
        : null;
      const nextUntil = new Date(until);
      const keep =
        currentUntil &&
        !Number.isNaN(currentUntil.getTime()) &&
        currentUntil.getTime() > nextUntil.getTime()
          ? currentUntil.toISOString()
          : until;

      const { error } = await supabaseAdmin
        .from("profiles")
        .update({ suspension_cancelaciones_hasta: keep })
        .eq("id", proveedorId);

      if (error) {
        console.error(
          "[cancelaciones-repetidas] No se pudo suspender:",
          error.message,
          { proveedorId },
        );
      } else {
        result.suspension_hasta = keep;
      }

      const mailProv = await sendPlatformEmail({
        tipo: "proveedor_cancelacion_3_suspension",
        user_id: proveedorId,
        booking_id: bookingId,
        suspension_hasta: keep,
      });
      if (mailProv.ok) {
        await logEmailSent(
          supabaseAdmin,
          proveedorId,
          EMAIL_TIPO_3_PROVEEDOR,
          bookingId,
        );
        result.emails.push(EMAIL_TIPO_3_PROVEEDOR);
      }

      if (
        !(await alreadySentEmail(
          supabaseAdmin,
          proveedorId,
          EMAIL_TIPO_3_SOPORTE,
          bookingId,
        ))
      ) {
        const mailSup = await sendPlatformEmail({
          tipo: "soporte_cancelacion_repetida",
          kind: "suspension_3",
          to: resolveSupportNotificationEmail(),
          user_id: proveedorId,
          booking_id: bookingId,
          count,
          suspension_hasta: keep,
        });
        if (mailSup.ok) {
          await logEmailSent(
            supabaseAdmin,
            proveedorId,
            EMAIL_TIPO_3_SOPORTE,
            bookingId,
          );
          result.emails.push(EMAIL_TIPO_3_SOPORTE);
        }
      }
    } else {
      result.suspension_hasta =
        (
          await supabaseAdmin
            .from("profiles")
            .select("suspension_cancelaciones_hasta")
            .eq("id", proveedorId)
            .maybeSingle()
        ).data?.suspension_cancelaciones_hasta || null;
    }
    return result;
  }

  if (
    !(await alreadySentEmail(
      supabaseAdmin,
      proveedorId,
      EMAIL_TIPO_4_SOPORTE,
      bookingId,
    ))
  ) {
    const { error } = await supabaseAdmin
      .from("profiles")
      .update({ requiere_revision_admin: true })
      .eq("id", proveedorId);
    if (error) {
      console.error(
        "[cancelaciones-repetidas] No se pudo marcar requiere_revision_admin:",
        error.message,
        { proveedorId },
      );
    }

    const mailSup = await sendPlatformEmail({
      tipo: "soporte_cancelacion_repetida",
      kind: "revision_4",
      to: resolveSupportNotificationEmail(),
      user_id: proveedorId,
      booking_id: bookingId,
      count,
    });
    if (mailSup.ok) {
      await logEmailSent(
        supabaseAdmin,
        proveedorId,
        EMAIL_TIPO_4_SOPORTE,
        bookingId,
      );
      result.emails.push(EMAIL_TIPO_4_SOPORTE);
    }
  }

  return result;
}
