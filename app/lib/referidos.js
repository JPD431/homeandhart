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

export {
  MOTIVO_ANTIFRAUDE_TARJETA,
  MOTIVO_ANTIFRAUDE_IP_TELEFONO,
  SENAL_CARD,
  SENAL_IP,
  SENAL_TELEFONO,
  collectReferidoAntifraudSignals,
  decideReferidoAntifraud,
  telefonoDigitsForMatch,
} from "@/app/lib/referidos-antifraude";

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
import {
  MOTIVO_ANTIFRAUDE_TARJETA,
  MOTIVO_ANTIFRAUDE_IP_TELEFONO,
  collectReferidoAntifraudSignals,
  decideReferidoAntifraud,
  notifySoporteReferidoRetenido,
} from "@/app/lib/referidos-antifraude";
import { grantReferidoCupo } from "@/app/lib/referido-cupos";
import {
  ORIGEN_REFERIDO,
  resolvePremioTipoParaReferidorCliente,
} from "@/app/lib/descuento-alojamiento";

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
  const payload = {
    referido_id: row.referido_id,
    referidor_id: row.referidor_id,
    booking_id: row.booking_id ?? null,
    resultado: row.resultado,
    motivo: row.motivo,
  };
  if (row.senales != null) {
    payload.senales = row.senales;
  }
  if (row.resuelto_por != null) payload.resuelto_por = row.resuelto_por;
  if (row.resuelto_at != null) payload.resuelto_at = row.resuelto_at;
  if (row.resolucion != null) payload.resolucion = row.resolucion;

  const { data, error } = await supabaseAdmin
    .from("referidos_premios_log")
    .insert(payload)
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("[referidos] Error escribiendo referidos_premios_log:", error);
    return null;
  }
  return data?.id || null;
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
 * ¿Hay un premio retenido sin resolver para este invitado?
 */
export async function findPremioRetenidoPendiente(
  supabaseAdmin,
  referidoId,
  bookingId = null,
) {
  let q = supabaseAdmin
    .from("referidos_premios_log")
    .select("id, booking_id, motivo, senales, created_at")
    .eq("referido_id", referidoId)
    .eq("resultado", "retenido")
    .is("resuelto_at", null)
    .order("created_at", { ascending: false })
    .limit(1);
  if (bookingId) {
    q = q.eq("booking_id", bookingId);
  }
  const { data, error } = await q.maybeSingle();
  if (error) {
    console.error("[referidos] Error leyendo retenido:", error);
    return null;
  }
  return data || null;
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
 * Aplica el premio al referidor (marca referido_premiado + contadores + log).
 * @returns {Promise<{ rewarded: boolean, reason?: string, referidorId?: string, logId?: string }>}
 */
export async function applyPremioReferidor(
  supabaseAdmin,
  {
    referidoUserId,
    referidorId,
    bookingId,
    senales = null,
    motivo = MOTIVO_CONCEDIDO,
  },
) {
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

  const resolvedReferidorId = marked.referido_por || referidorId;

  const { data: referidor, error: referidorError } = await supabaseAdmin
    .from("profiles")
    .select(
      "id, role, reservas_sin_comision_cliente, reservas_sin_comision_proveedor, referidos_count",
    )
    .eq("id", resolvedReferidorId)
    .maybeSingle();

  if (referidorError || !referidor) {
    console.error(
      "[referidos] Referidor no encontrado:",
      resolvedReferidorId,
      referidorError,
    );
    return { rewarded: false, reason: "referidor_missing" };
  }

  let tipoCupo =
    referidor.role === "proveedor" ? "proveedor" : "cliente";
  if (tipoCupo === "cliente") {
    tipoCupo = await resolvePremioTipoParaReferidorCliente(
      supabaseAdmin,
      referidor.id,
    );
  }

  let cupoId;
  try {
    cupoId = await grantReferidoCupo(supabaseAdmin, {
      referidorId: referidor.id,
      tipo: tipoCupo,
      logId: null,
      origen: ORIGEN_REFERIDO,
    });
  } catch (grantErr) {
    console.error(
      "[referidos] Error concediendo cupo ledger:",
      referidor.id,
      grantErr?.message ?? grantErr,
    );
    await supabaseAdmin
      .from("profiles")
      .update({ referido_premiado: false })
      .eq("id", referidoUserId)
      .eq("referido_premiado", true);
    return { rewarded: false, reason: "cupo_grant_error" };
  }

  const logId = await logPremioReferido(supabaseAdmin, {
    referido_id: referidoUserId,
    referidor_id: referidor.id,
    booking_id: bookingId,
    resultado: "concedido",
    motivo,
    senales: senales && senales.length ? senales : null,
  });

  if (cupoId && logId) {
    await supabaseAdmin
      .from("referido_cupos")
      .update({ log_id: logId })
      .eq("id", cupoId);
  }

  const { error: countError } = await supabaseAdmin
    .from("profiles")
    .update({
      referidos_count: (Number(referidor.referidos_count) || 0) + 1,
    })
    .eq("id", referidor.id);

  if (countError) {
    console.error(
      "[referidos] Error actualizando referidos_count:",
      referidor.id,
      countError,
    );
  }

  return {
    rewarded: true,
    referidorId: referidor.id,
    logId,
    cupoId,
    tipoCupo,
  };
}

/**
 * Premia al referidor cuando el referido tiene una reserva elegible.
 * Incluye antifraude (huella / IP+teléfono → retenido).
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

    const retenidoPendiente = await findPremioRetenidoPendiente(
      supabaseAdmin,
      referidoUserId,
    );
    if (retenidoPendiente) {
      return {
        rewarded: false,
        reason: "retenido",
        logId: retenidoPendiente.id,
      };
    }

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

    // Antifraude
    const signals = await collectReferidoAntifraudSignals(
      supabaseAdmin,
      referidorId,
      referidoUserId,
    );
    const decision = decideReferidoAntifraud(signals);

    if (decision.action === "retain") {
      const logId = await logPremioReferido(supabaseAdmin, {
        referido_id: referidoUserId,
        referidor_id: referidorId,
        booking_id: bookingId,
        resultado: "retenido",
        motivo: decision.motivo,
        senales: decision.senales,
      });
      await supabaseAdmin
        .from("profiles")
        .update({ premio_denegado_motivo: decision.motivo })
        .eq("id", referidoUserId)
        .eq("referido_premiado", false);

      await notifySoporteReferidoRetenido(supabaseAdmin, {
        referidorId,
        referidoId: referidoUserId,
        bookingId,
        motivo: decision.motivo,
        senales: decision.senales,
      });

      return {
        rewarded: false,
        reason: "retenido",
        motivo: decision.motivo,
        senales: decision.senales,
        logId,
      };
    }

    const grant = await applyPremioReferidor(supabaseAdmin, {
      referidoUserId,
      referidorId,
      bookingId,
      senales:
        decision.action === "grant_with_note" ? decision.senales : null,
      motivo: MOTIVO_CONCEDIDO,
    });

    return grant;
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
 * Admin: concede un premio retenido (respeta tope anual).
 */
export async function resolverPremioRetenidoConceder(
  supabaseAdmin,
  logId,
  adminUserId,
  opts = {},
) {
  const now = opts.now ?? Date.now();
  if (!logId || !adminUserId) {
    return { ok: false, reason: "missing_args" };
  }

  const { data: log, error } = await supabaseAdmin
    .from("referidos_premios_log")
    .select("*")
    .eq("id", logId)
    .eq("resultado", "retenido")
    .is("resuelto_at", null)
    .maybeSingle();

  if (error || !log) {
    return { ok: false, reason: "not_found" };
  }

  const { data: referido } = await supabaseAdmin
    .from("profiles")
    .select("id, referido_premiado")
    .eq("id", log.referido_id)
    .maybeSingle();

  if (referido?.referido_premiado) {
    await supabaseAdmin
      .from("referidos_premios_log")
      .update({
        resuelto_por: adminUserId,
        resuelto_at: new Date().toISOString(),
        resolucion: "concedido",
      })
      .eq("id", logId)
      .is("resuelto_at", null);
    return { ok: false, reason: "already_marked" };
  }

  let premios12m;
  try {
    premios12m = await countPremiosReferidor12m(
      supabaseAdmin,
      log.referidor_id,
      { now },
    );
  } catch {
    return { ok: false, reason: "tope_count_error" };
  }

  if (premios12m >= REFERIDO_TOPE_ANUAL) {
    return { ok: false, reason: MOTIVO_TOPE_ANUAL };
  }

  const grant = await applyPremioReferidor(supabaseAdmin, {
    referidoUserId: log.referido_id,
    referidorId: log.referidor_id,
    bookingId: log.booking_id,
    senales: log.senales,
    motivo: MOTIVO_CONCEDIDO,
  });

  if (!grant.rewarded) {
    return { ok: false, reason: grant.reason || "grant_failed" };
  }

  const resolvedAt = new Date().toISOString();
  await supabaseAdmin
    .from("referidos_premios_log")
    .update({
      resuelto_por: adminUserId,
      resuelto_at: resolvedAt,
      resolucion: "concedido",
    })
    .eq("id", logId)
    .is("resuelto_at", null);

  return { ok: true, referidorId: grant.referidorId };
}

/**
 * Admin: deniega un premio retenido.
 */
export async function resolverPremioRetenidoDenegar(
  supabaseAdmin,
  logId,
  adminUserId,
  opts = {},
) {
  const motivo =
    typeof opts.motivo === "string" && opts.motivo.trim()
      ? opts.motivo.trim().slice(0, 120)
      : "antifraude_denegado_manual";

  if (!logId || !adminUserId) {
    return { ok: false, reason: "missing_args" };
  }

  const resolvedAt = new Date().toISOString();
  const { data: updated, error } = await supabaseAdmin
    .from("referidos_premios_log")
    .update({
      resultado: "denegado",
      motivo,
      resuelto_por: adminUserId,
      resuelto_at: resolvedAt,
      resolucion: "denegado",
    })
    .eq("id", logId)
    .eq("resultado", "retenido")
    .is("resuelto_at", null)
    .select("referido_id")
    .maybeSingle();

  if (error) {
    console.error("[referidos] denegar retenido:", error);
    return { ok: false, reason: "update_error" };
  }
  if (!updated) {
    return { ok: false, reason: "not_found" };
  }

  await supabaseAdmin
    .from("profiles")
    .update({ premio_denegado_motivo: motivo })
    .eq("id", updated.referido_id)
    .eq("referido_premiado", false);

  return { ok: true };
}

/**
 * Cron: reintenta premios pendientes (tras 72 h).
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
    retained: 0,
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

    const retenido = await findPremioRetenidoPendiente(supabaseAdmin, perfil.id);
    if (retenido) {
      stats.retained += 1;
      continue;
    }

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
      if (result.reason === "retenido") {
        stats.retained += 1;
        break;
      }
      if (
        result.reason === MOTIVO_TOPE_ANUAL ||
        result.reason === MOTIVO_AUTO_DEAL ||
        result.reason === MOTIVO_SAME_FAMILIA ||
        result.reason === MOTIVO_IMPORTE_INSUFICIENTE ||
        result.reason === MOTIVO_REEMBOLSADA ||
        result.reason === MOTIVO_CANCELADA ||
        result.reason === MOTIVO_ANTIFRAUDE_TARJETA ||
        result.reason === MOTIVO_ANTIFRAUDE_IP_TELEFONO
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
