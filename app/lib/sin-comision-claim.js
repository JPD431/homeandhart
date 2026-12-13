import "server-only";

import { consumeReferidoCupoFifo } from "@/app/lib/referido-cupos";

/**
 * Claim atómico de cupo "reserva sin comisión" (M10).
 * Idempotente por key: reintento devuelve el mismo boolean sin re-decrementar.
 * Si el claim aplica y hay cupo de referido disponible, lo marca usado (FIFO).
 */

/**
 * @param {import("@supabase/supabase-js").SupabaseClient} supabaseAdmin
 * @param {string} userId
 * @param {'cliente'|'proveedor'} role
 * @param {string} idempotencyKey
 * @param {{ bookingId?: string|null }} [opts]
 * @returns {Promise<boolean>} true si se aplicó la exención (contador decrementado)
 */
export async function claimReservaSinComision(
  supabaseAdmin,
  userId,
  role,
  idempotencyKey,
  opts = {},
) {
  if (!userId || !idempotencyKey || (role !== "cliente" && role !== "proveedor")) {
    return false;
  }

  const { data, error } = await supabaseAdmin.rpc("claim_reserva_sin_comision", {
    p_user_id: userId,
    p_role: role,
    p_idempotency_key: idempotencyKey,
  });

  if (error) {
    throw new Error(error.message || "Error al reclamar reserva sin comisión");
  }

  const applied = data === true;
  if (applied) {
    try {
      await consumeReferidoCupoFifo(supabaseAdmin, userId, role, {
        bookingId: opts.bookingId ?? null,
        claimKey: idempotencyKey,
      });
    } catch (cupoErr) {
      console.error(
        "[sin-comision] Error marcando cupo de referido tras claim:",
        cupoErr?.message ?? cupoErr,
        { userId, role, idempotencyKey },
      );
      // El claim del contador ya se aplicó; no revertimos aquí para no romper el pago.
      // El cron de caducidad y restauración siguen operando por claim_key/booking_id.
    }
  }

  return applied;
}

/**
 * Revierte un claim previo (restaura contador si se había decrementado).
 * @param {import("@supabase/supabase-js").SupabaseClient} supabaseAdmin
 * @param {string} idempotencyKey
 */
export async function releaseReservaSinComision(supabaseAdmin, idempotencyKey) {
  if (!idempotencyKey) return false;

  const { data, error } = await supabaseAdmin.rpc(
    "release_reserva_sin_comision",
    { p_idempotency_key: idempotencyKey },
  );

  if (error) {
    console.error(
      "[sin-comision] Error liberando claim:",
      error.message,
      { idempotencyKey },
    );
    throw new Error(error.message || "Error al liberar reserva sin comisión");
  }

  return data === true;
}

/**
 * Borra el claim sin devolver el contador (cupo referido caducado al cancelar).
 */
export async function discardSinComisionClaim(supabaseAdmin, idempotencyKey) {
  if (!idempotencyKey) return false;
  const { data, error } = await supabaseAdmin.rpc("discard_sin_comision_claim", {
    p_idempotency_key: idempotencyKey,
  });
  if (error) {
    throw new Error(error.message || "Error al descartar claim sin comisión");
  }
  return data === true;
}
