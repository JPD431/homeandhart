import { isCanceladoEstado } from "@/app/lib/booking-display";
import {
  discardSinComisionClaim,
  releaseReservaSinComision,
} from "@/app/lib/sin-comision-claim";
import { restoreReferidoCupoOnCancel } from "@/app/lib/referido-cupos";

/** Misma key que en bookings/complete al reclamar el cupo del cliente. */
export function sinComisionClienteIdempotencyKey(grupoReserva) {
  return `sin-comision:cliente:grupo:${grupoReserva}`;
}

/**
 * ¿Esta reserva gastó un cupo de reserva sin comisión del cliente?
 * Se marca en bookings.cliente_sin_comision al hacer el claim en complete.
 */
export function bookingUsoReservaSinComisionCliente(booking) {
  return booking?.cliente_sin_comision === true;
}

/**
 * Devuelve el cupo del cliente al cancelar (antes de completar).
 * - Solo si bookings.cliente_sin_comision === true
 * - En grupos: solo cuando no queda otra línea activa del mismo grupo con el cupo
 * - Si el cupo era de referido y ya caducó: no restaura contador
 * - Idempotente: releaseReservaSinComision borra el claim; reintentos no suman otra vez
 *
 * @param {import("@supabase/supabase-js").SupabaseClient} supabaseAdmin
 * @param {{
 *   id: string,
 *   cliente_sin_comision?: boolean | null,
 *   grupo_reserva?: string | null,
 * }} booking
 * @param {string} [logPrefix]
 */
export async function restaurarReservaSinComisionClienteCancel(
  supabaseAdmin,
  booking,
  logPrefix = "[sin-comision-cancel]",
) {
  if (!bookingUsoReservaSinComisionCliente(booking)) {
    return { restored: false, skipped: true, reason: "no_uso_cupo" };
  }

  const grupo = booking.grupo_reserva;
  if (!grupo) {
    console.error(
      `${logPrefix} Booking con cliente_sin_comision sin grupo_reserva; no se puede liberar el claim`,
      { bookingId: booking.id },
    );
    return { restored: false, skipped: true, reason: "sin_grupo_reserva" };
  }

  const { data: siblings, error: siblingsError } = await supabaseAdmin
    .from("bookings")
    .select("id, estado")
    .eq("grupo_reserva", grupo)
    .eq("cliente_sin_comision", true)
    .neq("id", booking.id);

  if (siblingsError) {
    console.error(
      `${logPrefix} Error comprobando hermanos del grupo:`,
      siblingsError.message,
      { bookingId: booking.id, grupo },
    );
    throw new Error(siblingsError.message);
  }

  const activos = (siblings ?? []).filter(
    (s) => s?.estado && !isCanceladoEstado(s.estado),
  );
  if (activos.length > 0) {
    return {
      restored: false,
      skipped: true,
      reason: "hermanos_activos",
      activos: activos.length,
    };
  }

  const key = sinComisionClienteIdempotencyKey(grupo);

  let cupoResult = "not_found";
  try {
    cupoResult = await restoreReferidoCupoOnCancel(supabaseAdmin, {
      bookingId: booking.id,
      claimKey: key,
    });
  } catch (cupoErr) {
    console.error(
      `${logPrefix} Error restaurando cupo de referido:`,
      cupoErr?.message ?? cupoErr,
      { bookingId: booking.id },
    );
    throw cupoErr;
  }

  if (cupoResult === "expired") {
    await discardSinComisionClaim(supabaseAdmin, key);
    return {
      restored: false,
      skipped: true,
      reason: "cupo_caducado",
      idempotencyKey: key,
      cupoResult,
    };
  }

  const restored = await releaseReservaSinComision(supabaseAdmin, key);

  return {
    restored: restored === true,
    skipped: restored !== true,
    reason: restored === true ? "restored" : "already_released",
    idempotencyKey: key,
    cupoResult,
  };
}
