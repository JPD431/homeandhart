import "server-only";

import {
  findNinosBookingId,
  persistSaludCuidadoForBooking,
} from "@/app/lib/salud-cuidado";

/**
 * Tras crear bookings: guarda datos de cuidado + consentimientos si aplica.
 * Si falla, ejecuta el mismo rollback que las casillas de checkout.
 *
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {{
 *   userId: string,
 *   saludPersist: null | {
 *     skip: boolean,
 *     row?: Record<string, string | null>,
 *     ipAddress?: string | null,
 *   },
 *   insertedBookings: Array<{ id: string, service_id?: string }>,
 *   insertedBookingIds: string[],
 *   serviceMap: Map<string, { vertical?: string | null }> | Record<string, { vertical?: string | null }>,
 *   paymentIntentIdsForRollback?: string[],
 *   sinComisionIdempotencyKey?: string|null,
 *   creditoIdempotencyKey?: string|null,
 *   grupoReserva?: string|null,
 * }} args
 * @param {{
 *   rollbackInsertedBookings: (bookingIds: string[], paymentIntentIds: string[]) => Promise<void>,
 *   releaseReservaSinComision?: (admin: unknown, key: string) => Promise<unknown>,
 *   releaseCreditoDebito?: (admin: unknown, key: string) => Promise<unknown>,
 * }} hooks
 */
export async function persistSaludCuidadoOrAbort(admin, args, hooks) {
  const saludPersist = args.saludPersist;
  if (!saludPersist || saludPersist.skip) {
    return { ok: true, skipped: true };
  }

  const ninosBookingId = findNinosBookingId(
    args.insertedBookings,
    args.serviceMap,
  );
  if (!ninosBookingId) {
    return {
      ok: false,
      error:
        "No se encontró la reserva de niñera para guardar los datos de cuidado.",
    };
  }

  let recorded;
  try {
    recorded = await persistSaludCuidadoForBooking(admin, {
      userId: args.userId,
      bookingId: ninosBookingId,
      row: saludPersist.row,
      ipAddress: saludPersist.ipAddress ?? null,
    });
  } catch (err) {
    recorded = {
      ok: false,
      error:
        err?.message ||
        "No se pudieron guardar los datos de cuidado. Inténtalo de nuevo.",
    };
  }

  if (recorded.ok) return { ok: true, booking_id: ninosBookingId };

  console.error(
    "[salud-cuidado] Abortando reserva: no se guardaron datos/consentimientos:",
    recorded.error,
    {
      booking_ids: args.insertedBookingIds,
      grupo_reserva: args.grupoReserva,
    },
  );

  if (args.insertedBookingIds?.length) {
    try {
      await admin
        .from("disponibilidad")
        .delete()
        .in("booking_id", args.insertedBookingIds);
    } catch (dispErr) {
      console.error(
        "[salud-cuidado] Error borrando disponibilidad tras fallo:",
        dispErr?.message ?? dispErr,
      );
    }
  }

  await hooks.rollbackInsertedBookings(
    args.insertedBookingIds,
    args.paymentIntentIdsForRollback || [],
  );

  if (args.sinComisionIdempotencyKey && hooks.releaseReservaSinComision) {
    try {
      await hooks.releaseReservaSinComision(
        admin,
        args.sinComisionIdempotencyKey,
      );
    } catch (releaseErr) {
      console.error(
        "[salud-cuidado] Error liberando claim sin comisión:",
        releaseErr?.message ?? releaseErr,
      );
    }
  }
  if (args.creditoIdempotencyKey && hooks.releaseCreditoDebito) {
    try {
      await hooks.releaseCreditoDebito(admin, args.creditoIdempotencyKey);
    } catch (releaseErr) {
      console.error(
        "[salud-cuidado] Error liberando crédito:",
        releaseErr?.message ?? releaseErr,
      );
    }
  }

  return {
    ok: false,
    error:
      "No se pudo guardar la prueba de aceptación de los datos de cuidado. No se ha completado la reserva; inténtalo de nuevo.",
    detail: recorded.error || null,
  };
}
