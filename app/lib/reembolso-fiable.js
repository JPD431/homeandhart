import { resolveSupportNotificationEmail } from "@/app/lib/cert-sexuales-caducidad";
import { sendPlatformEmail } from "@/app/lib/send-platform-email";
import {
  aplicarReembolsoStripeBooking,
  roundMoney,
} from "@/app/lib/stripe-reembolso";

export const REEMBOLSO_MAX_INTENTOS = 5;
/** Aviso a soporte si lleva ≥10 días en pendiente (SLA legal ordenar ≤14 días naturales). */
export const REEMBOLSO_ALERTA_DIAS = 10;

export const REEMBOLSO_ESTADOS_ACTIVOS_CANCEL = new Set([
  "cancelada",
  "cancelada_proveedor",
  "cancelada_garantia",
]);

/**
 * Clave de idempotencia Stripe según el tipo de cancelación.
 * Debe coincidir con cancelar-cliente / cancel-proveedor.
 */
export function getReembolsoIdempotencyKey(booking) {
  const estado = booking?.estado;
  if (estado === "cancelada") {
    return `refund:cancel-cliente:${booking.id}`;
  }
  if (estado === "cancelada_proveedor" || estado === "cancelada_garantia") {
    return `refund:cancel-proveedor:${booking.id}`;
  }
  return `refund:cancel-cliente:${booking.id}`;
}

/** Importe tarjeta a reembolsar a partir de columnas persistidas. */
export function getReembolsoTarjetaPendiente(booking) {
  const total = Number(booking?.reembolso_cliente_total);
  const credito = Number(booking?.reembolso_cliente_credito) || 0;
  if (!Number.isFinite(total) || total <= 0) return 0;
  return roundMoney(Math.max(0, total - credito));
}

export function isReembolsoPendienteUi(booking) {
  return (
    booking?.reembolso_estado === "pendiente" ||
    booking?.reembolso_estado === "fallido"
  );
}

/**
 * Persiste resultado tras un intento de reembolso Stripe.
 * - ok → completado
 * - fail primera vez / reintento < max → pendiente (+ pendiente_desde si null)
 * - fail con intentos ≥ max → fallido
 * Dispara alertas a soporte (dedupe vía email_logs).
 */
export async function registrarResultadoReembolso(
  supabaseAdmin,
  booking,
  { stripe_ok, stripe_error = null, incrementIntentos = true } = {},
) {
  if (!booking?.id || !supabaseAdmin) {
    return { estado: null };
  }

  if (booking.reembolso_estado === "completado" && stripe_ok) {
    return {
      estado: "completado",
      intentos: Number(booking.reembolso_intentos) || 0,
      already_completed: true,
    };
  }

  const prevIntentos = Number(booking.reembolso_intentos) || 0;
  const intentos = incrementIntentos ? prevIntentos + 1 : Math.max(1, prevIntentos);
  const errorText = stripe_error
    ? String(stripe_error).slice(0, 2000)
    : null;

  if (stripe_ok) {
    const { error } = await supabaseAdmin
      .from("bookings")
      .update({
        reembolso_estado: "completado",
        reembolso_intentos: intentos,
        reembolso_ultimo_error: null,
      })
      .eq("id", booking.id);

    if (error) {
      console.error("[reembolso-fiable] No se pudo marcar completado:", error, {
        bookingId: booking.id,
      });
    }
    return { estado: "completado", intentos };
  }

  const alcanzaMax = intentos >= REEMBOLSO_MAX_INTENTOS;
  const estado = alcanzaMax ? "fallido" : "pendiente";
  const wasAlreadyPendiente = booking.reembolso_estado === "pendiente";
  const pendienteDesde =
    booking.reembolso_pendiente_desde || new Date().toISOString();

  const patch = {
    reembolso_estado: estado,
    reembolso_intentos: intentos,
    reembolso_ultimo_error: errorText,
  };
  if (!booking.reembolso_pendiente_desde) {
    patch.reembolso_pendiente_desde = pendienteDesde;
  }

  const { error } = await supabaseAdmin
    .from("bookings")
    .update(patch)
    .eq("id", booking.id);

  if (error) {
    console.error("[reembolso-fiable] No se pudo marcar", estado, error, {
      bookingId: booking.id,
    });
  }

  const updated = {
    ...booking,
    ...patch,
    reembolso_pendiente_desde:
      patch.reembolso_pendiente_desde || booking.reembolso_pendiente_desde,
  };

  if (estado === "pendiente" && !wasAlreadyPendiente) {
    await alertarSoporteReembolso(supabaseAdmin, updated, "pendiente");
  }
  if (estado === "fallido" && booking.reembolso_estado !== "fallido") {
    await alertarSoporteReembolso(supabaseAdmin, updated, "fallido");
  }

  return { estado, intentos, stripe_error: errorText };
}

async function alreadySentSoporte(supabaseAdmin, tipo, bookingId, userId) {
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

async function logSentSoporte(supabaseAdmin, tipo, bookingId, userId) {
  if (!userId || !bookingId) return;
  const { error } = await supabaseAdmin.from("email_logs").insert({
    user_id: userId,
    tipo,
    booking_id: bookingId,
  });
  if (error && error.code !== "23505") {
    console.error("[reembolso-fiable] email_logs:", error.message, {
      tipo,
      bookingId,
    });
  }
}

/**
 * Email a soporte: un solo envío por reserva y evento (pendiente | fallido | 10d).
 */
export async function alertarSoporteReembolso(supabaseAdmin, booking, kind) {
  const tipo =
    kind === "fallido"
      ? "soporte_reembolso_fallido"
      : kind === "10d"
        ? "soporte_reembolso_10d"
        : "soporte_reembolso_pendiente";

  const userId = booking.cliente_id;
  if (!userId) return { ok: false, reason: "no_cliente" };

  if (await alreadySentSoporte(supabaseAdmin, tipo, booking.id, userId)) {
    return { ok: true, already_sent: true };
  }

  const to = resolveSupportNotificationEmail();
  const result = await sendPlatformEmail({
    tipo: "soporte_reembolso_alerta",
    to,
    kind,
    booking_id: booking.id,
    cliente_id: booking.cliente_id,
    payment_intent_id: booking.payment_intent_id || null,
    reembolso_intentos: booking.reembolso_intentos,
    reembolso_ultimo_error: booking.reembolso_ultimo_error,
    reembolso_pendiente_desde: booking.reembolso_pendiente_desde,
    reembolso_tarjeta: getReembolsoTarjetaPendiente(booking),
  });

  if (result.ok) {
    await logSentSoporte(supabaseAdmin, tipo, booking.id, userId);
  } else {
    console.error("[reembolso-fiable] Falló email soporte:", result.error, {
      bookingId: booking.id,
      kind,
    });
  }
  return result;
}

/**
 * Un intento de reembolso para una reserva ya cancelada en 'pendiente'.
 */
export async function reintentarReembolsoBooking(supabaseAdmin, stripe, booking) {
  const tarjeta = getReembolsoTarjetaPendiente(booking);
  if (!(tarjeta > 0) || !booking.payment_intent_id) {
    return registrarResultadoReembolso(supabaseAdmin, booking, {
      stripe_ok: true,
      incrementIntentos: true,
    });
  }

  let stripe_ok = false;
  let stripe_error = null;
  try {
    const result = await aplicarReembolsoStripeBooking(
      stripe,
      booking.payment_intent_id,
      tarjeta,
      {
        idempotencyKey: getReembolsoIdempotencyKey(booking),
        supabaseAdmin,
        bookingId: booking.id,
      },
    );
    stripe_ok = result.stripe_ok !== false;
    stripe_error = result.stripe_error || null;
  } catch (err) {
    stripe_ok = false;
    stripe_error = err?.message ?? String(err);
  }

  return registrarResultadoReembolso(supabaseAdmin, booking, {
    stripe_ok,
    stripe_error,
    incrementIntentos: true,
  });
}

function daysPending(pendienteDesde, now = new Date()) {
  if (!pendienteDesde) return 0;
  const start = new Date(pendienteDesde).getTime();
  if (!Number.isFinite(start)) return 0;
  return (now.getTime() - start) / (1000 * 60 * 60 * 24);
}

/**
 * Cron: reintenta pendientes (< max intentos) y avisa a 10+ días.
 */
export async function runReembolsosPendientes(supabaseAdmin, stripe, { now = new Date() } = {}) {
  const stats = {
    scanned: 0,
    retried: 0,
    completed: 0,
    failed: 0,
    alerted_10d: 0,
    errors: [],
  };

  const { data: rows, error } = await supabaseAdmin
    .from("bookings")
    .select(
      "id, estado, cliente_id, payment_intent_id, reembolso_estado, reembolso_intentos, reembolso_ultimo_error, reembolso_pendiente_desde, reembolso_cliente_total, reembolso_cliente_credito",
    )
    .eq("reembolso_estado", "pendiente")
    .in("estado", [...REEMBOLSO_ESTADOS_ACTIVOS_CANCEL]);

  if (error) {
    throw new Error(error.message || "Error cargando reembolsos pendientes");
  }

  for (const booking of rows || []) {
    stats.scanned += 1;
    try {
      const intentos = Number(booking.reembolso_intentos) || 0;

      if (daysPending(booking.reembolso_pendiente_desde, now) >= REEMBOLSO_ALERTA_DIAS) {
        const alert = await alertarSoporteReembolso(
          supabaseAdmin,
          booking,
          "10d",
        );
        if (alert?.ok && !alert.already_sent) stats.alerted_10d += 1;
      }

      if (intentos >= REEMBOLSO_MAX_INTENTOS) {
        const { error: failErr } = await supabaseAdmin
          .from("bookings")
          .update({ reembolso_estado: "fallido" })
          .eq("id", booking.id)
          .eq("reembolso_estado", "pendiente");
        if (!failErr) {
          stats.failed += 1;
          await alertarSoporteReembolso(
            supabaseAdmin,
            { ...booking, reembolso_estado: "fallido" },
            "fallido",
          );
        }
        continue;
      }

      stats.retried += 1;
      const result = await reintentarReembolsoBooking(
        supabaseAdmin,
        stripe,
        booking,
      );
      if (result.estado === "completado") stats.completed += 1;
      else if (result.estado === "fallido") stats.failed += 1;
    } catch (err) {
      stats.errors.push(`${booking.id}: ${err?.message || String(err)}`);
    }
  }

  return stats;
}
