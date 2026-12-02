import {
  calcularReembolsoTotal,
  devolverCreditoCliente,
  roundMoney,
} from "@/app/lib/stripe-reembolso";

/**
 * Clave de abono al restaurar credito_aplicado tras cancelación del proveedor.
 * No es indemnización: solo devuelve el crédito que el cliente usó al pagar.
 */
export function creditRestoreKeyCancelProveedor(bookingId) {
  return `credit-restore:cancel-proveedor:${bookingId}`;
}

/**
 * Restaura booking.credito_aplicado al saldo del cliente.
 * Idempotente vía RPC credit_credito_disponible (misma key en reintentos).
 *
 * @param {import("@supabase/supabase-js").SupabaseClient} supabaseAdmin
 * @param {{
 *   id: string,
 *   cliente_id?: string | null,
 *   credito_aplicado?: number | string | null,
 *   precio_total?: number | string | null,
 * }} booking
 * @param {string} [logPrefix]
 * @returns {Promise<{
 *   credito_devuelto: number,
 *   skipped: boolean,
 *   reason?: string,
 *   reembolso: ReturnType<typeof calcularReembolsoTotal>,
 * }>}
 */
export async function restaurarCreditoAplicadoCancelProveedor(
  supabaseAdmin,
  booking,
  logPrefix = "[bookings/cancel-proveedor]",
) {
  const reembolso = calcularReembolsoTotal(booking);
  const credito = roundMoney(reembolso.credito);

  if (!booking?.id || !booking?.cliente_id || !(credito > 0)) {
    return {
      credito_devuelto: 0,
      skipped: true,
      reason: "sin_credito",
      reembolso,
    };
  }

  const abonado = await devolverCreditoCliente(
    supabaseAdmin,
    booking.cliente_id,
    credito,
    logPrefix,
    { idempotencyKey: creditRestoreKeyCancelProveedor(booking.id) },
  );

  // Auditoría en la fila (best-effort; la idempotencia real es la RPC).
  try {
    await supabaseAdmin
      .from("bookings")
      .update({
        reembolso_cliente_pct: 100,
        reembolso_cliente_total: reembolso.bruto,
        reembolso_cliente_credito: credito,
      })
      .eq("id", booking.id)
      .is("reembolso_cliente_credito", null);
  } catch (err) {
    console.error(
      `${logPrefix} No se pudo guardar reembolso_cliente_credito:`,
      err?.message ?? err,
      { bookingId: booking.id },
    );
  }

  return {
    credito_devuelto: abonado,
    skipped: false,
    reembolso,
  };
}
