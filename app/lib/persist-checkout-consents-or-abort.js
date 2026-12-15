import "server-only";

import { recordCheckoutConsentsForBookings } from "@/app/lib/checkout-consents";

/**
 * Guarda casillas obligatorias de checkout (no marketing).
 * Si falla, ejecuta el rollback inyectado (borra reservas / cancela PIs / libera crédito).
 *
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {{
 *   userId: string,
 *   checkoutConsentPersist: {
 *     consents?: object,
 *     requireWithdrawal?: boolean,
 *     requireMascotas?: boolean,
 *     ipAddress?: string|null,
 *   }|null,
 *   insertedBookings: Array<{ id: string }>,
 *   insertedBookingIds: string[],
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
 * @returns {Promise<{ ok: true } | { ok: false, error: string, detail?: string|null }>}
 */
export async function persistCheckoutConsentsOrAbort(admin, args, hooks) {
  const {
    userId,
    checkoutConsentPersist,
    insertedBookings,
    insertedBookingIds,
    paymentIntentIdsForRollback = [],
    sinComisionIdempotencyKey = null,
    creditoIdempotencyKey = null,
    grupoReserva = null,
  } = args;

  let recorded = { ok: false, error: "Faltan aceptaciones de checkout." };
  try {
    if (!checkoutConsentPersist?.consents) {
      recorded = {
        ok: false,
        error:
          "No se pudo guardar la prueba de aceptación del pago. Inténtalo de nuevo.",
      };
    } else {
      recorded = await recordCheckoutConsentsForBookings(admin, {
        userId,
        consents: checkoutConsentPersist.consents,
        requireWithdrawal: checkoutConsentPersist.requireWithdrawal === true,
        requireMascotas: checkoutConsentPersist.requireMascotas === true,
        bookingIds: (insertedBookings || []).map((b) => b.id),
        ipAddress: checkoutConsentPersist.ipAddress ?? null,
      });
    }
  } catch (consentErr) {
    recorded = {
      ok: false,
      error:
        consentErr?.message ||
        "No se pudo guardar la prueba de aceptación del pago. Inténtalo de nuevo.",
    };
  }

  if (recorded.ok) return { ok: true };

  console.error(
    "[checkout-consents] Abortando reserva: no se guardaron consentimientos:",
    recorded.error,
    { booking_ids: insertedBookingIds, grupo_reserva: grupoReserva },
  );

  if (insertedBookingIds?.length) {
    try {
      await admin.from("disponibilidad").delete().in("booking_id", insertedBookingIds);
    } catch (dispErr) {
      console.error(
        "[checkout-consents] Error borrando disponibilidad tras fallo de consents:",
        dispErr?.message ?? dispErr,
      );
    }
  }

  await hooks.rollbackInsertedBookings(
    insertedBookingIds,
    paymentIntentIdsForRollback,
  );

  if (sinComisionIdempotencyKey && hooks.releaseReservaSinComision) {
    try {
      await hooks.releaseReservaSinComision(admin, sinComisionIdempotencyKey);
    } catch (releaseErr) {
      console.error(
        "[checkout-consents] Error liberando claim sin comisión tras fallo consents:",
        releaseErr?.message ?? releaseErr,
      );
    }
  }
  if (creditoIdempotencyKey && hooks.releaseCreditoDebito) {
    try {
      await hooks.releaseCreditoDebito(admin, creditoIdempotencyKey);
    } catch (releaseErr) {
      console.error(
        "[checkout-consents] Error liberando crédito tras fallo consents:",
        releaseErr?.message ?? releaseErr,
      );
    }
  }

  return {
    ok: false,
    error:
      "No se pudo guardar la prueba de aceptación del pago. No se ha completado la reserva; inténtalo de nuevo.",
    detail: recorded.error || null,
  };
}
