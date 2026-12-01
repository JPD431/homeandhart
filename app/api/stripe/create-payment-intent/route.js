import Stripe from "stripe";
import { authorizeAuthenticatedClient } from "@/app/lib/stripe-api-auth";
import { assertUserIsDniVerified } from "@/app/lib/dni";
import { assertUserHasTelefono } from "@/app/lib/profile-telefono";
import {
  isPagoPermitido,
  PAGOS_CERRADOS_CODE,
  PAGOS_CERRADOS_ERROR,
} from "@/app/lib/pagos-modo-cerrado";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { enforceRateLimit } from "@/app/lib/rate-limit";
import {
  resolveCheckoutWithdrawalRequired,
  validateCheckoutConsents,
} from "@/app/lib/checkout-consents";

const supabaseAdmin = createServiceClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
);

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

/** Mínimo de Stripe para cargos EUR (manual capture / holds). */
const MIN_AMOUNT_EUR = 0.5;
/** Tope de sanidad: evita holds gigantes por manipulación del body. */
const MAX_AMOUNT_EUR = 50_000;

export async function POST(request) {
  try {
    const body = await request.json();
    const {
      amount,
      currency = "eur",
      metadata,
      customer,
      payment_method,
      confirm_saved,
      setup_future_usage,
      checkout_consents,
      checkout_contexts,
    } = body ?? {};

    const clienteId = metadata?.cliente_id;
    const auth = await authorizeAuthenticatedClient(request, { clienteId });
    if (!auth.ok) {
      return Response.json({ error: auth.error }, { status: auth.status });
    }

    // Modo cerrado: solo emails en PAGOS_SOLO_EMAILS (cron interno exento).
    if (auth.source !== "cron") {
      // Email del JWT de sesión (getUser); nunca del body.
      if (!isPagoPermitido(auth.user?.email)) {
        return Response.json(
          { error: PAGOS_CERRADOS_ERROR, code: PAGOS_CERRADOS_CODE },
          { status: 403 },
        );
      }
    }

    // Crons internos no se rate-limitan; clientes sí (15/min).
    if (auth.source !== "cron") {
      const limited = await enforceRateLimit(request, {
        limit: 15,
        window: "1 m",
        prefix: "create-payment-intent",
        userId: auth.user?.id || clienteId,
      });
      if (limited) return limited;
    }

    if (!clienteId) {
      return Response.json(
        { error: "Falta metadata.cliente_id en la retención de pago." },
        { status: 400 },
      );
    }

    // Casillas de checkout: obligatorias para clientes (no cron).
    if (auth.source !== "cron") {
      const contexts = Array.isArray(checkout_contexts)
        ? checkout_contexts
        : metadata?.service_id
          ? [
              {
                service_id: String(metadata.service_id),
                fecha_inicio: body?.fecha_inicio ?? null,
                hora: body?.hora ?? null,
              },
            ]
          : [];

      if (contexts.length === 0) {
        return Response.json(
          {
            error: "Faltan contextos de servicio para validar el consentimiento.",
            code: "checkout_consents_required",
          },
          { status: 400 },
        );
      }

      const resolved = await resolveCheckoutWithdrawalRequired(
        supabaseAdmin,
        contexts,
      );
      if (!resolved.ok) {
        return Response.json({ error: resolved.error }, { status: 400 });
      }

      const validated = validateCheckoutConsents(checkout_consents || {}, {
        requireWithdrawal: resolved.requireWithdrawal,
      });
      if (!validated.ok) {
        return Response.json(
          {
            error: validated.error,
            missing: validated.missing,
            code: "checkout_consents_required",
          },
          { status: 400 },
        );
      }
    }

    const amountEur = Number(amount);
    if (!Number.isFinite(amountEur)) {
      return Response.json(
        { error: "Importe de retención inválido." },
        { status: 400 },
      );
    }

    const amountCents = Math.round(amountEur * 100);
    if (amountCents < Math.round(MIN_AMOUNT_EUR * 100)) {
      return Response.json(
        {
          error: `El importe mínimo de retención es ${MIN_AMOUNT_EUR.toFixed(2).replace(".", ",")}€.`,
        },
        { status: 400 },
      );
    }
    if (amountCents > Math.round(MAX_AMOUNT_EUR * 100)) {
      return Response.json(
        {
          error: `El importe de retención supera el máximo permitido (${MAX_AMOUNT_EUR.toLocaleString("es-ES")}€).`,
        },
        { status: 400 },
      );
    }

    const dniCheck = await assertUserIsDniVerified(supabaseAdmin, clienteId);
    if (!dniCheck.ok) {
      return Response.json(dniCheck.body, { status: dniCheck.status });
    }

    const telefonoCheck = await assertUserHasTelefono(supabaseAdmin, clienteId);
    if (!telefonoCheck.ok) {
      return Response.json(telefonoCheck.body, {
        status: telefonoCheck.status,
      });
    }

    // El amount sigue viniendo del cliente (tarjeta tras crédito, por servicio).
    // complete recalcula desde BD y rechaza si no cuadra ±2¢ (autoritativo).
    const intentParams = {
      amount: amountCents,
      currency,
      capture_method: "manual",
      metadata,
    };

    if (customer) intentParams.customer = customer;

    if (setup_future_usage) {
      intentParams.setup_future_usage = setup_future_usage;
    }

    if (confirm_saved && customer && payment_method) {
      intentParams.payment_method = payment_method;
    }

    const paymentIntent = await stripe.paymentIntents.create(intentParams);

    return Response.json({
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}
