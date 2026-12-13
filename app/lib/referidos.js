export {
  REFERIDO_MIN_PAGO_EUR,
  REFERIDO_INCIDENCIA_HORAS,
  REFERIDO_TOPE_ANUAL,
  REFERIDO_TOPE_VENTANA_MESES,
  CODIGO_REFERIDO_ALPHABET,
  MOTIVO_TOPE_ANUAL,
  MOTIVO_WAITING_72H,
  MOTIVO_IMPORTE_INSUFICIENTE,
  MOTIVO_REEMBOLSADA,
  MOTIVO_CANCELADA,
  MOTIVO_AUTO_DEAL,
  MOTIVO_SAME_FAMILIA,
  MOTIVO_CONCEDIDO,
  normalizeNombreForCodigo,
  generateCodigoReferido,
  isCodigoReferidoFormatoNuevo,
  buildReferralLink,
  stripePaidEur,
  bookingEstaReembolsada,
  evaluateReferidoBookingEligibility,
  ventanaTopeReferidosDesde,
} from "@/app/lib/referidos-core";

import {
  MOTIVO_TOPE_ANUAL,
  MOTIVO_WAITING_72H,
  MOTIVO_AUTO_DEAL,
  MOTIVO_SAME_FAMILIA,
  MOTIVO_IMPORTE_INSUFICIENTE,
  MOTIVO_REEMBOLSADA,
  MOTIVO_CANCELADA,
  MOTIVO_CONCEDIDO,
  REFERIDO_TOPE_ANUAL,
  evaluateReferidoBookingEligibility,
  ventanaTopeReferidosDesde,
} from "@/app/lib/referidos-core";

async function referidorEnMismaFamilia(supabaseAdmin, familiaId, referidorId) {
  if (!familiaId || !referidorId) return false;
  const { data, error } = await supabaseAdmin
    .from("familia_miembros")
    .select("id")
    .eq("familia_id", familiaId)
    .eq("perfil_id", referidorId)
    .eq("estado", "activo")
    .maybeSingle();
  if (error) {
    console.error(
      "[referidos] Error comprobando familia del referidor:",
      familiaId,
      referidorId,
      error,
    );
    return false;
  }
  return Boolean(data);
}

async function logPremioReferido(supabaseAdmin, row) {
  const { error } = await supabaseAdmin.from("referidos_premios_log").insert({
    referido_id: row.referido_id,
    referidor_id: row.referidor_id,
    booking_id: row.booking_id ?? null,
    resultado: row.resultado,
    motivo: row.motivo,
  });
  if (error) {
    console.error("[referidos] Error escribiendo referidos_premios_log:", error);
  }
}

async function yaLogueadoDenegado(
  supabaseAdmin,
  { referidoId, bookingId, motivo },
) {
  let q = supabaseAdmin
    .from("referidos_premios_log")
    .select("id")
    .eq("referido_id", referidoId)
    .eq("resultado", "denegado")
    .eq("motivo", motivo);
  if (bookingId) {
    q = q.eq("booking_id", bookingId);
  }
  const { data, error } = await q.limit(1).maybeSingle();
  if (error) {
    console.error("[referidos] Error leyendo log denegado:", error);
    return false;
  }
  return Boolean(data);
}

/**
 * Cuenta premios concedidos al referidor en los últimos 12 meses.
 */
export async function countPremiosReferidor12m(
  supabaseAdmin,
  referidorId,
  opts = {},
) {
  const since = ventanaTopeReferidosDesde(opts.now ?? Date.now());
  const { count, error } = await supabaseAdmin
    .from("referidos_premios_log")
    .select("id", { count: "exact", head: true })
    .eq("referidor_id", referidorId)
    .eq("resultado", "concedido")
    .gte("created_at", since);

  if (error) {
    console.error("[referidos] Error contando tope anual:", error);
    throw new Error(error.message || "Error contando premios de referido");
  }
  return Number(count) || 0;
}

/**
 * Premia al referidor cuando el referido tiene una reserva elegible.
 * Condiciones: completada, pago Stripe ≥ 40 €, no reembolsada/cancelada,
 * ≥ 72 h desde fin del servicio, tope 8/12 meses.
 * Idempotente vía referido_premiado. Si waiting_72h → no marca; el cron reintenta.
 *
 * @param {string} referidoUserId
 * @param {import("@supabase/supabase-js").SupabaseClient} supabaseAdmin
 * @param {{ bookingId: string, now?: Date | number }} opts
 */
export async function rewardReferidorPrimeraReserva(
  referidoUserId,
  supabaseAdmin,
  opts = {},
) {
  const bookingId =
    typeof opts?.bookingId === "string" ? opts.bookingId.trim() : "";
  const now = opts.now ?? Date.now();

  try {
    if (!referidoUserId || !bookingId) {
      return { rewarded: false, reason: "missing_args" };
    }

    const { data: referido, error: referidoError } = await supabaseAdmin
      .from("profiles")
      .select("referido_por, referido_premiado")
      .eq("id", referidoUserId)
      .maybeSingle();

    if (referidoError) {
      console.error(
        "[referidos] Error cargando perfil referido:",
        referidoUserId,
        referidoError,
      );
      return { rewarded: false, reason: "referido_error" };
    }

    if (!referido?.referido_por || referido.referido_premiado) {
      return { rewarded: false, reason: "not_eligible" };
    }

    const referidorId = referido.referido_por;

    const { data: booking, error: bookingError } = await supabaseAdmin
      .from("bookings")
      .select(
        "id, cliente_id, service_id, estado, familia_id, fecha_inicio, fecha_fin, precio_total, credito_aplicado, payment_intent_id, reembolso_estado, reembolso_cliente_total, reembolso_cliente_credito, services:service_id(proveedor_id)",
      )
      .eq("id", bookingId)
      .maybeSingle();

    if (bookingError) {
      console.error(
        "[referidos] Error cargando booking:",
        bookingId,
        bookingError,
      );
      return { rewarded: false, reason: "booking_error" };
    }

    if (!booking || booking.cliente_id !== referidoUserId) {
      return { rewarded: false, reason: "booking_mismatch" };
    }

    const eligibility = evaluateReferidoBookingEligibility(booking, { now });
    if (!eligibility.ok) {
      if (eligibility.reason === MOTIVO_WAITING_72H) {
        return { rewarded: false, reason: MOTIVO_WAITING_72H };
      }
      if (eligibility.reason === "not_completed") {
        return { rewarded: false, reason: "not_completed" };
      }

      if (
        eligibility.permanent &&
        !(await yaLogueadoDenegado(supabaseAdmin, {
          referidoId: referidoUserId,
          bookingId,
          motivo: eligibility.reason,
        }))
      ) {
        await logPremioReferido(supabaseAdmin, {
          referido_id: referidoUserId,
          referidor_id: referidorId,
          booking_id: bookingId,
          resultado: "denegado",
          motivo: eligibility.reason,
        });
        await supabaseAdmin
          .from("profiles")
          .update({ premio_denegado_motivo: eligibility.reason })
          .eq("id", referidoUserId)
          .eq("referido_premiado", false);
      }

      return { rewarded: false, reason: eligibility.reason };
    }

    const proveedorId = booking.services?.proveedor_id || null;
    if (proveedorId && proveedorId === referidorId) {
      console.info("[referidos] Skip premio (auto-deal proveedor=referidor)", {
        referidoUserId,
        bookingId,
        referidorId,
      });
      if (
        !(await yaLogueadoDenegado(supabaseAdmin, {
          referidoId: referidoUserId,
          bookingId,
          motivo: MOTIVO_AUTO_DEAL,
        }))
      ) {
        await logPremioReferido(supabaseAdmin, {
          referido_id: referidoUserId,
          referidor_id: referidorId,
          booking_id: bookingId,
          resultado: "denegado",
          motivo: MOTIVO_AUTO_DEAL,
        });
      }
      return { rewarded: false, reason: MOTIVO_AUTO_DEAL };
    }

    if (
      await referidorEnMismaFamilia(
        supabaseAdmin,
        booking.familia_id,
        referidorId,
      )
    ) {
      console.info("[referidos] Skip premio (misma familia)", {
        referidoUserId,
        bookingId,
        referidorId,
        familiaId: booking.familia_id,
      });
      if (
        !(await yaLogueadoDenegado(supabaseAdmin, {
          referidoId: referidoUserId,
          bookingId,
          motivo: MOTIVO_SAME_FAMILIA,
        }))
      ) {
        await logPremioReferido(supabaseAdmin, {
          referido_id: referidoUserId,
          referidor_id: referidorId,
          booking_id: bookingId,
          resultado: "denegado",
          motivo: MOTIVO_SAME_FAMILIA,
        });
      }
      return { rewarded: false, reason: MOTIVO_SAME_FAMILIA };
    }

    let premios12m;
    try {
      premios12m = await countPremiosReferidor12m(supabaseAdmin, referidorId, {
        now,
      });
    } catch {
      return { rewarded: false, reason: "tope_count_error" };
    }

    if (premios12m >= REFERIDO_TOPE_ANUAL) {
      if (
        !(await yaLogueadoDenegado(supabaseAdmin, {
          referidoId: referidoUserId,
          bookingId,
          motivo: MOTIVO_TOPE_ANUAL,
        }))
      ) {
        await logPremioReferido(supabaseAdmin, {
          referido_id: referidoUserId,
          referidor_id: referidorId,
          booking_id: bookingId,
          resultado: "denegado",
          motivo: MOTIVO_TOPE_ANUAL,
        });
        await supabaseAdmin
          .from("profiles")
          .update({ premio_denegado_motivo: MOTIVO_TOPE_ANUAL })
          .eq("id", referidoUserId)
          .eq("referido_premiado", false);
      }
      return { rewarded: false, reason: MOTIVO_TOPE_ANUAL };
    }

    const { data: marked, error: markError } = await supabaseAdmin
      .from("profiles")
      .update({
        referido_premiado: true,
        premio_denegado_motivo: null,
      })
      .eq("id", referidoUserId)
      .eq("referido_premiado", false)
      .select("referido_por")
      .maybeSingle();

    if (markError) {
      console.error(
        "[referidos] Error marcando referido_premiado:",
        referidoUserId,
        markError,
      );
      return { rewarded: false, reason: "mark_error" };
    }

    if (!marked?.referido_por) {
      return { rewarded: false, reason: "already_marked" };
    }

    const { data: referidor, error: referidorError } = await supabaseAdmin
      .from("profiles")
      .select(
        "id, role, reservas_sin_comision_cliente, reservas_sin_comision_proveedor, referidos_count",
      )
      .eq("id", marked.referido_por)
      .maybeSingle();

    if (referidorError || !referidor) {
      console.error(
        "[referidos] Referidor no encontrado:",
        marked.referido_por,
        referidorError,
      );
      return { rewarded: false, reason: "referidor_missing" };
    }

    const updatePayload = {
      referidos_count: (Number(referidor.referidos_count) || 0) + 1,
    };

    if (referidor.role === "proveedor") {
      updatePayload.reservas_sin_comision_proveedor =
        (Number(referidor.reservas_sin_comision_proveedor) || 0) + 1;
    } else {
      updatePayload.reservas_sin_comision_cliente =
        (Number(referidor.reservas_sin_comision_cliente) || 0) + 1;
    }

    const { error: rewardError } = await supabaseAdmin
      .from("profiles")
      .update(updatePayload)
      .eq("id", referidor.id);

    if (rewardError) {
      console.error(
        "[referidos] Error actualizando contadores del referidor:",
        referidor.id,
        rewardError,
      );
      return { rewarded: false, reason: "reward_error" };
    }

    await logPremioReferido(supabaseAdmin, {
      referido_id: referidoUserId,
      referidor_id: referidor.id,
      booking_id: bookingId,
      resultado: "concedido",
      motivo: MOTIVO_CONCEDIDO,
    });

    return { rewarded: true, referidorId: referidor.id };
  } catch (err) {
    console.error(
      "[referidos] rewardReferidorPrimeraReserva:",
      referidoUserId,
      err,
    );
    return { rewarded: false, reason: "exception" };
  }
}

/**
 * Busca reservas completadas del invitado aún no premiado y reintenta el premio.
 * Usado por el cron diario tras las 72 h.
 *
 * @param {import("@supabase/supabase-js").SupabaseClient} supabaseAdmin
 * @param {{ limit?: number, now?: Date | number }} [opts]
 */
export async function processReferidosPremiosPendientes(
  supabaseAdmin,
  opts = {},
) {
  const limit = Number(opts.limit) > 0 ? Number(opts.limit) : 100;
  const now = opts.now ?? Date.now();
  const stats = {
    scanned: 0,
    rewarded: 0,
    waiting: 0,
    denied: 0,
    skipped: 0,
    errors: [],
  };

  const { data: pendientes, error } = await supabaseAdmin
    .from("profiles")
    .select("id, referido_por")
    .not("referido_por", "is", null)
    .eq("referido_premiado", false)
    .limit(limit);

  if (error) {
    console.error("[referidos] Error listando pendientes:", error);
    return {
      ...stats,
      errors: [error.message || String(error)],
    };
  }

  for (const perfil of pendientes || []) {
    stats.scanned += 1;
    const { data: bookings, error: bErr } = await supabaseAdmin
      .from("bookings")
      .select(
        "id, estado, fecha_inicio, fecha_fin, precio_total, credito_aplicado, reembolso_estado, reembolso_cliente_total, reembolso_cliente_credito",
      )
      .eq("cliente_id", perfil.id)
      .eq("estado", "completada")
      .order("completada_at", { ascending: true })
      .limit(20);

    if (bErr) {
      stats.errors.push(`${perfil.id}: ${bErr.message}`);
      continue;
    }

    if (!bookings?.length) {
      stats.skipped += 1;
      continue;
    }

    for (const b of bookings) {
      const result = await rewardReferidorPrimeraReserva(
        perfil.id,
        supabaseAdmin,
        { bookingId: b.id, now },
      );
      if (result.rewarded) {
        stats.rewarded += 1;
        break;
      }
      if (result.reason === MOTIVO_WAITING_72H) {
        stats.waiting += 1;
        continue;
      }
      if (
        result.reason === MOTIVO_TOPE_ANUAL ||
        result.reason === MOTIVO_AUTO_DEAL ||
        result.reason === MOTIVO_SAME_FAMILIA ||
        result.reason === MOTIVO_IMPORTE_INSUFICIENTE ||
        result.reason === MOTIVO_REEMBOLSADA ||
        result.reason === MOTIVO_CANCELADA
      ) {
        stats.denied += 1;
        if (result.reason === MOTIVO_TOPE_ANUAL) {
          break;
        }
        continue;
      }
      if (
        result.reason === "not_eligible" ||
        result.reason === "already_marked"
      ) {
        stats.skipped += 1;
        break;
      }
    }
  }

  return stats;
}
