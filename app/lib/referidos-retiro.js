import "server-only";

import { sendPlatformEmail } from "@/app/lib/send-platform-email";

export const RETIRO_MOTIVO_CANCELACION = "cancelacion";
export const RETIRO_MOTIVO_REEMBOLSO_TOTAL = "reembolso_total";
export const RETIRO_MOTIVO_REEMBOLSO_PARCIAL = "reembolso_parcial_gt50";
export const RETIRO_MOTIVO_INCIDENCIA_CLIENTE = "incidencia_favor_cliente";

/**
 * ¿Un reembolso/reparto a favor del cliente supera el 50 % del importe?
 * @param {{ importeCliente?: number|string|null, precioTotal?: number|string|null }} opts
 */
export function shouldRetirarPremioPorReembolsoParcial({
  importeCliente,
  precioTotal,
} = {}) {
  const cliente = Number(importeCliente);
  const total = Number(precioTotal);
  if (!Number.isFinite(cliente) || !Number.isFinite(total) || total <= 0) {
    return false;
  }
  return cliente > total * 0.5;
}

/**
 * RPC retirar_premio_referido + email si el cupo estaba disponible.
 * Nunca lanza: errores se loguean (no debe romper cancelación/reembolso).
 *
 * @param {import("@supabase/supabase-js").SupabaseClient} supabaseAdmin
 * @param {string} bookingId
 * @param {string} [motivo]
 * @returns {Promise<{ ok: boolean, action?: string, notify?: boolean, error?: string, raw?: object }>}
 */
export async function retirarPremioReferido(
  supabaseAdmin,
  bookingId,
  motivo = RETIRO_MOTIVO_CANCELACION,
) {
  if (!supabaseAdmin || !bookingId) {
    return { ok: false, error: "missing_args" };
  }

  try {
    const { data, error } = await supabaseAdmin.rpc("retirar_premio_referido", {
      p_booking_id: bookingId,
      p_motivo: String(motivo || RETIRO_MOTIVO_CANCELACION).slice(0, 120),
    });

    if (error) {
      console.error(
        "[referidos-retiro] RPC:",
        error.message,
        { bookingId, motivo },
      );
      return { ok: false, error: error.message };
    }

    const raw = data && typeof data === "object" ? data : {};
    const action = raw.action || "noop";
    const notify = raw.notify === true;

    if (notify && raw.referidor_id) {
      try {
        const mail = await sendPlatformEmail({
          tipo: "referido_premio_retirado",
          user_id: raw.referidor_id,
          referidor_id: raw.referidor_id,
          motivo: motivo,
        });
        if (!mail?.ok) {
          console.error(
            "[referidos-retiro] email falló:",
            mail?.error,
            { bookingId, referidorId: raw.referidor_id },
          );
        }
      } catch (mailErr) {
        console.error(
          "[referidos-retiro] email excepción:",
          mailErr?.message || mailErr,
          { bookingId },
        );
      }
    }

    return {
      ok: true,
      action,
      notify,
      log_id: raw.log_id || null,
      referidor_id: raw.referidor_id || null,
      raw,
    };
  } catch (err) {
    console.error(
      "[referidos-retiro] excepción:",
      err?.message || err,
      { bookingId, motivo },
    );
    return { ok: false, error: err?.message || String(err) };
  }
}

/**
 * Tras cancelación de la reserva origen del premio.
 */
export async function retirarPremioTrasCancelacion(supabaseAdmin, bookingId) {
  return retirarPremioReferido(
    supabaseAdmin,
    bookingId,
    RETIRO_MOTIVO_CANCELACION,
  );
}

/**
 * Tras reembolso total (incidencia).
 */
export async function retirarPremioTrasReembolsoTotal(supabaseAdmin, bookingId) {
  return retirarPremioReferido(
    supabaseAdmin,
    bookingId,
    RETIRO_MOTIVO_REEMBOLSO_TOTAL,
  );
}

/**
 * Tras reparto/reembolso parcial si el cliente recibe >50 %.
 */
export async function retirarPremioTrasReembolsoParcialSiAplica(
  supabaseAdmin,
  bookingId,
  { importeCliente, precioTotal } = {},
) {
  if (
    !shouldRetirarPremioPorReembolsoParcial({ importeCliente, precioTotal })
  ) {
    return { ok: true, action: "skip_lt50", notify: false };
  }
  return retirarPremioReferido(
    supabaseAdmin,
    bookingId,
    RETIRO_MOTIVO_REEMBOLSO_PARCIAL,
  );
}
