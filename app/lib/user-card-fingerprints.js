import "server-only";

/**
 * Extrae fingerprint de tarjeta desde un Charge / PaymentIntent de Stripe.
 * @param {object | null | undefined} chargeOrPi
 * @returns {string | null}
 */
export function extractCardFingerprint(chargeOrPi) {
  if (!chargeOrPi || typeof chargeOrPi !== "object") return null;

  const fromCharge =
    chargeOrPi.payment_method_details?.card?.fingerprint ||
    chargeOrPi.card?.fingerprint ||
    null;
  if (typeof fromCharge === "string" && fromCharge.trim()) {
    return fromCharge.trim();
  }

  const latest = chargeOrPi.latest_charge;
  if (latest && typeof latest === "object") {
    return extractCardFingerprint(latest);
  }

  return null;
}

/**
 * Guarda la huella de tarjeta del cliente que pagó el PaymentIntent.
 * Idempotente (UNIQUE user_id + fingerprint).
 *
 * @param {import("@supabase/supabase-js").SupabaseClient} supabaseAdmin
 * @param {import("stripe").default} stripe
 * @param {string} paymentIntentId
 * @param {object} [paymentIntent] — PI ya recuperado (opcional)
 */
export async function saveCardFingerprintForPaymentIntent(
  supabaseAdmin,
  stripe,
  paymentIntentId,
  paymentIntent = null,
) {
  if (!supabaseAdmin || !stripe || !paymentIntentId) {
    return { saved: false, reason: "missing_args" };
  }

  try {
    let pi = paymentIntent;
    if (!pi || typeof pi !== "object") {
      pi = await stripe.paymentIntents.retrieve(paymentIntentId, {
        expand: ["latest_charge"],
      });
    }

    if (pi?.status !== "succeeded") {
      return { saved: false, reason: "pi_not_succeeded" };
    }

    let fingerprint = extractCardFingerprint(pi);
    if (!fingerprint) {
      const chargeId =
        typeof pi.latest_charge === "string"
          ? pi.latest_charge
          : pi.latest_charge?.id;
      if (chargeId) {
        const charge = await stripe.charges.retrieve(chargeId);
        fingerprint = extractCardFingerprint(charge);
      }
    }

    if (!fingerprint) {
      return { saved: false, reason: "no_fingerprint" };
    }

    const { data: booking, error: bookingError } = await supabaseAdmin
      .from("bookings")
      .select("cliente_id")
      .eq("payment_intent_id", paymentIntentId)
      .not("cliente_id", "is", null)
      .limit(1)
      .maybeSingle();

    if (bookingError) {
      console.error(
        "[card-fingerprint] Error buscando booking:",
        bookingError.message,
      );
      return { saved: false, reason: "booking_error" };
    }

    const userId = booking?.cliente_id;
    if (!userId) {
      return { saved: false, reason: "no_cliente" };
    }

    const { error: upsertError } = await supabaseAdmin
      .from("user_card_fingerprints")
      .upsert(
        { user_id: userId, fingerprint },
        { onConflict: "user_id,fingerprint", ignoreDuplicates: true },
      );

    if (upsertError) {
      console.error(
        "[card-fingerprint] Error guardando huella:",
        upsertError.message,
      );
      return { saved: false, reason: "upsert_error" };
    }

    return { saved: true, userId, fingerprint };
  } catch (err) {
    console.error(
      "[card-fingerprint] Excepción:",
      err?.message ?? err,
      paymentIntentId,
    );
    return { saved: false, reason: "exception" };
  }
}
