import "server-only";

import { executeAccountAnonymizationAndBan } from "@/app/lib/delete-account-execute";
import { sendPlatformEmail } from "@/app/lib/send-platform-email";
import { extractMediaStoragePath } from "@/app/lib/delete-account-storage";
import { STORAGE_BUCKET_MEDIA } from "@/app/lib/storage-buckets";
import { loadAccountAnonymizeBlockFlags } from "@/app/lib/account-anonymize-blocks";
import {
  INACTIVE_WARNING_GRACE_DAYS,
  MESSAGE_INCIDENCIA_PROTECT_MONTHS,
  RETENTION,
  RETENTION_BATCH_SIZE,
  assertRetentionSafe,
  cutoffIsoFromDays,
  effectiveEmailLogsDays,
  resolveRetentionDays,
} from "@/app/lib/retention-policy";
import {
  INACTIVE_WARNING_TIPO,
  MESSAGE_ACTIVE_BOOKING_STATES,
  bookingProtectsMessages,
  conversationMessageRetentionDecision,
  getInactiveAnonymizeBlockReason,
  hasCompletedInactiveGrace,
  isBookingIncidenciaTextEligibleForScrub,
  isClosedReportEligibleForScrub,
  isInactiveWarningStillValid,
  nextMessageCursor,
  shouldMarkInactiveWarning,
} from "@/app/lib/retention-guards";

const ACTIVE_BOOKING_STATES = [...MESSAGE_ACTIVE_BOOKING_STATES];
const MSG_PLACEHOLDER = "[mensaje eliminado por antigüedad]";
/** Páginas máximas de Auth por ejecución (100 users/página). */
const INACTIVE_AUTH_MAX_PAGES = 500;
/** Páginas de mensajes por ejecución para no atascarse en inelegibles. */
const MESSAGES_MAX_PAGES = 20;

/**
 * @typedef {{ dryRun: boolean, affected: number, skipped?: number, details?: object, status: 'ok'|'skipped'|'error', error?: string }} JobResult
 */

function skipped(reason) {
  console.log(`[retention] ${reason}`);
  return { dryRun: true, affected: 0, status: "skipped", details: { reason } };
}

function daysOrSkip(key) {
  const days = resolveRetentionDays(RETENTION[key], key);
  if (days == null) {
    return { days: null, result: skipped(`${key}: desactivado`) };
  }
  return { days, result: null };
}

async function selectIds(admin, table, buildQuery) {
  let q = admin.from(table).select("id");
  q = buildQuery(q);
  const { data, error } = await q.limit(RETENTION_BATCH_SIZE);
  if (error) throw error;
  return (data || []).map((r) => r.id).filter(Boolean);
}

/**
 * Notificaciones leídas antiguas → DELETE
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {boolean} dryRun
 * @returns {Promise<JobResult>}
 */
export async function jobNotificationsRead(admin, dryRun) {
  assertRetentionSafe(["notifications"]);
  const { days, result } = daysOrSkip("NOTIFICATIONS_READ_DAYS");
  if (result) return result;

  const cutoff = cutoffIsoFromDays(days);
  const ids = await selectIds(admin, "notifications", (q) =>
    q.eq("leida", true).lt("created_at", cutoff),
  );

  if (dryRun || ids.length === 0) {
    return {
      dryRun,
      affected: ids.length,
      status: "ok",
      details: { cutoff, action: dryRun ? "would_delete" : "none" },
    };
  }

  const { error } = await admin.from("notifications").delete().in("id", ids);
  if (error) throw error;
  return {
    dryRun: false,
    affected: ids.length,
    status: "ok",
    details: { cutoff, action: "deleted" },
  };
}

/**
 * Notificaciones NO leídas > plazo → DELETE
 * (propuesto 365d; efectivo solo si RETENTION.NOTIFICATIONS_UNREAD_DAYS no es null)
 */
export async function jobNotificationsUnread(admin, dryRun) {
  assertRetentionSafe(["notifications"]);
  const { days, result } = daysOrSkip("NOTIFICATIONS_UNREAD_DAYS");
  if (result) return result;

  const cutoff = cutoffIsoFromDays(days);
  const ids = await selectIds(admin, "notifications", (q) =>
    q.eq("leida", false).lt("created_at", cutoff),
  );

  if (dryRun || ids.length === 0) {
    return {
      dryRun,
      affected: ids.length,
      status: "ok",
      details: { cutoff, action: dryRun ? "would_delete" : "none" },
    };
  }

  const { error } = await admin.from("notifications").delete().in("id", ids);
  if (error) throw error;
  return {
    dryRun: false,
    affected: ids.length,
    status: "ok",
    details: { cutoff, action: "deleted" },
  };
}

/**
 * email_logs antiguos → DELETE (política: 6 meses / 180 días).
 * Plazo efectivo con suelo mínimo EMAIL_LOGS_MIN_DAYS (30) para no borrar
 * la marca de aviso de inactividad antes de la gracia (14 días).
 * Con 180 días el aviso de inactividad sigue disponible durante toda la gracia.
 */
export async function jobEmailLogs(admin, dryRun) {
  assertRetentionSafe(["email_logs"]);
  const days = effectiveEmailLogsDays(RETENTION.EMAIL_LOGS_DAYS);
  if (days == null) {
    return skipped("EMAIL_LOGS_DAYS: desactivado");
  }

  const cutoff = cutoffIsoFromDays(days);
  let ids = [];
  try {
    ids = await selectIds(admin, "email_logs", (q) =>
      q.lt("enviado_at", cutoff),
    );
  } catch (err) {
    console.warn(
      "[retention] email_logs.enviado_at falló, probando created_at:",
      err?.message,
    );
    ids = await selectIds(admin, "email_logs", (q) =>
      q.lt("created_at", cutoff),
    );
  }

  if (dryRun || ids.length === 0) {
    return {
      dryRun,
      affected: ids.length,
      status: "ok",
      details: {
        cutoff,
        effective_days: days,
        action: dryRun ? "would_delete" : "none",
      },
    };
  }

  const { error } = await admin.from("email_logs").delete().in("id", ids);
  if (error) throw error;
  return {
    dryRun: false,
    affected: ids.length,
    status: "ok",
    details: { cutoff, effective_days: days, action: "deleted" },
  };
}

/**
 * stripe_descuadre_alerts → DELETE
 */
export async function jobStripeAlerts(admin, dryRun) {
  assertRetentionSafe(["stripe_descuadre_alerts"]);
  const { days, result } = daysOrSkip("STRIPE_ALERTS_DAYS");
  if (result) return result;

  const cutoff = cutoffIsoFromDays(days);
  const { data, error } = await admin
    .from("stripe_descuadre_alerts")
    .select("dedupe_key")
    .lt("created_at", cutoff)
    .limit(RETENTION_BATCH_SIZE);
  if (error) throw error;
  const keys = (data || []).map((r) => r.dedupe_key).filter(Boolean);

  if (dryRun || keys.length === 0) {
    return {
      dryRun,
      affected: keys.length,
      status: "ok",
      details: { cutoff, action: dryRun ? "would_delete" : "none" },
    };
  }

  const { error: delErr } = await admin
    .from("stripe_descuadre_alerts")
    .delete()
    .in("dedupe_key", keys);
  if (delErr) throw delErr;
  return {
    dryRun: false,
    affected: keys.length,
    status: "ok",
    details: { cutoff, action: "deleted" },
  };
}

/**
 * Denuncias (reports) resueltas O desestimadas → scrub descripcion/motivo.
 * 12 meses desde resolved_at si existe; si no, created_at.
 * (Textos de incidencia de reserva en bookings: jobBookingIncidenciaTexts.)
 */
export async function jobReportsResolved(admin, dryRun) {
  assertRetentionSafe(["reports"]);
  const { days, result } = daysOrSkip("REPORTS_RESOLVED_DAYS");
  if (result) return result;

  const cutoff = cutoffIsoFromDays(days);
  const { data, error } = await admin
    .from("reports")
    .select("id, descripcion, motivo, estado, resolved_at, created_at")
    .in("estado", ["resuelto", "desestimado"])
    .or("descripcion.not.is.null,motivo.not.is.null")
    .order("created_at", { ascending: true })
    .limit(RETENTION_BATCH_SIZE * 3);
  if (error) throw error;

  const eligible = (data || []).filter((r) =>
    isClosedReportEligibleForScrub(r, cutoff),
  );
  const rows = eligible.slice(0, RETENTION_BATCH_SIZE);
  const ids = rows.map((r) => r.id);

  if (dryRun || ids.length === 0) {
    return {
      dryRun,
      affected: ids.length,
      status: "ok",
      details: {
        cutoff,
        action: dryRun ? "would_scrub" : "none",
        scanned: (data || []).length,
      },
    };
  }

  const { error: updErr } = await admin
    .from("reports")
    .update({ descripcion: null, motivo: "[eliminado por antigüedad]" })
    .in("id", ids);
  if (updErr) throw updErr;
  return {
    dryRun: false,
    affected: ids.length,
    status: "ok",
    details: { cutoff, action: "scrubbed" },
  };
}

/**
 * ¿Hay reserva entre A y B que protege el chat (activa o incidencia)?
 */
async function conversationHasActiveBooking(admin, a, b) {
  const { data: asCliente } = await admin
    .from("bookings")
    .select("id, services!inner(proveedor_id)")
    .eq("cliente_id", a)
    .in("estado", ACTIVE_BOOKING_STATES)
    .eq("services.proveedor_id", b)
    .limit(1);
  if (asCliente?.length) return true;

  const { data: asProv } = await admin
    .from("bookings")
    .select("id, services!inner(proveedor_id)")
    .eq("cliente_id", b)
    .in("estado", ACTIVE_BOOKING_STATES)
    .eq("services.proveedor_id", a)
    .limit(1);
  return Boolean(asProv?.length);
}

/**
 * Incidencia abierta o resuelta < 12 meses entre participantes.
 */
async function conversationProtectedByIncidencia(admin, a, b) {
  const selectCols = "id, estado, resolucion_at, services!inner(proveedor_id)";
  const { data: asCliente } = await admin
    .from("bookings")
    .select(selectCols)
    .eq("cliente_id", a)
    .in("estado", ["incidencia", "incidencia_resuelta"])
    .eq("services.proveedor_id", b)
    .limit(20);
  if ((asCliente || []).some((bk) => bookingProtectsMessages(bk))) {
    return true;
  }

  const { data: asProv } = await admin
    .from("bookings")
    .select(selectCols)
    .eq("cliente_id", b)
    .in("estado", ["incidencia", "incidencia_resuelta"])
    .eq("services.proveedor_id", a)
    .limit(20);
  return (asProv || []).some((bk) => bookingProtectsMessages(bk));
}

const JOINT_BOOKING_COLS =
  "id, estado, fecha_inicio, fecha_fin, completada_at, resolucion_at, services!inner(proveedor_id)";

/**
 * Reservas entre el par de participantes (cliente ↔ proveedor).
 * Las conversaciones no tienen booking_id; el vínculo es solo el par de usuarios.
 */
async function loadJointBookings(admin, a, b) {
  const { data: asCliente, error: errA } = await admin
    .from("bookings")
    .select(JOINT_BOOKING_COLS)
    .eq("cliente_id", a)
    .eq("services.proveedor_id", b)
    .limit(50);
  if (errA) throw errA;

  const { data: asProv, error: errB } = await admin
    .from("bookings")
    .select(JOINT_BOOKING_COLS)
    .eq("cliente_id", b)
    .eq("services.proveedor_id", a)
    .limit(50);
  if (errB) throw errB;

  return [...(asCliente || []), ...(asProv || [])];
}

/**
 * Mensajes: 12 meses desde la FINALIZACIÓN de la Reserva ligada al par
 * cliente/proveedor. Sin reserva conjunta → fallback por antigüedad del
 * último mensaje. Conserva protecciones (reserva activa / incidencia).
 * Paginación con cursor para no atascarse en inelegibles.
 */
export async function jobMessages(admin, dryRun) {
  assertRetentionSafe(["messages", "conversations"]);
  const { days, result } = daysOrSkip("MESSAGES_DAYS");
  if (result) return result;

  const cutoff = cutoffIsoFromDays(days);
  /** @type {string[]} */
  const toAnonymize = [];
  let scanned = 0;
  let skippedProtected = 0;
  let skippedNotEligible = 0;
  let bookingEndMode = 0;
  let fallbackMode = 0;
  /** @type {{ created_at: string, id: string }|null} */
  let cursor = null;
  let pages = 0;

  while (
    toAnonymize.length < RETENTION_BATCH_SIZE &&
    pages < MESSAGES_MAX_PAGES
  ) {
    pages += 1;
    // Candidatos: mensajes aún no anonimizados. La elegibilidad real
    // (fin de reserva vs antigüedad) se decide por conversación.
    let q = admin
      .from("messages")
      .select("id, conversation_id, content, created_at")
      .neq("content", MSG_PLACEHOLDER)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(RETENTION_BATCH_SIZE);

    if (cursor) {
      q = q.or(
        `created_at.gt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.gt.${cursor.id})`,
      );
    }

    const { data: oldMsgs, error: msgErr } = await q;
    if (msgErr) throw msgErr;

    const candidates = oldMsgs || [];
    if (candidates.length === 0) break;
    scanned += candidates.length;

    const next = nextMessageCursor(candidates);
    if (next) cursor = next;

    const convIds = [...new Set(candidates.map((m) => m.conversation_id))];
    const { data: convs, error: convErr } = await admin
      .from("conversations")
      .select("id, participant_a_id, participant_b_id")
      .in("id", convIds);
    if (convErr) throw convErr;

    const convMap = Object.fromEntries((convs || []).map((c) => [c.id, c]));
    /** @type {Record<string, ReturnType<typeof conversationMessageRetentionDecision>>} */
    const decisionByConv = {};

    const lastByConv = {};
    const { data: recentCheck } = await admin
      .from("messages")
      .select("conversation_id, created_at")
      .in("conversation_id", convIds)
      .order("created_at", { ascending: false });
    for (const m of recentCheck || []) {
      if (!lastByConv[m.conversation_id]) {
        lastByConv[m.conversation_id] = m.created_at;
      }
    }

    for (const c of convs || []) {
      const a = c.participant_a_id;
      const b = c.participant_b_id;
      const hasActive = await conversationHasActiveBooking(admin, a, b);
      const incidenciaProtects = hasActive
        ? false
        : await conversationProtectedByIncidencia(admin, a, b);
      const jointBookings =
        hasActive || incidenciaProtects
          ? []
          : await loadJointBookings(admin, a, b);
      decisionByConv[c.id] = conversationMessageRetentionDecision({
        hasActiveBooking: hasActive,
        incidenciaProtects,
        jointBookings,
        lastMessageAt: lastByConv[c.id] || null,
        cutoffIso: cutoff,
      });
    }

    for (const m of candidates) {
      if (toAnonymize.length >= RETENTION_BATCH_SIZE) break;
      if (!convMap[m.conversation_id]) {
        skippedNotEligible += 1;
        continue;
      }
      const decision = decisionByConv[m.conversation_id];
      if (!decision) {
        skippedNotEligible += 1;
        continue;
      }
      if (decision.mode === "protected" || !decision.eligible) {
        if (decision.mode === "protected") skippedProtected += 1;
        else skippedNotEligible += 1;
        continue;
      }
      // Fallback sin reserva: solo mensajes anteriores al cutoff.
      if (
        decision.mode === "message_age_fallback" &&
        new Date(m.created_at) >= new Date(cutoff)
      ) {
        skippedNotEligible += 1;
        continue;
      }
      if (decision.mode === "booking_end") bookingEndMode += 1;
      else fallbackMode += 1;
      toAnonymize.push(m.id);
    }

    if (candidates.length < RETENTION_BATCH_SIZE) break;
  }

  const ids = toAnonymize;

  if (dryRun || ids.length === 0) {
    return {
      dryRun,
      affected: ids.length,
      skipped: skippedProtected + skippedNotEligible,
      status: "ok",
      details: {
        cutoff,
        action: dryRun ? "would_anonymize" : "none",
        scanned,
        pages,
        skipped_incidencia_or_active: skippedProtected,
        skipped_not_eligible: skippedNotEligible,
        by_booking_end: bookingEndMode,
        by_message_age_fallback: fallbackMode,
        protect_months: MESSAGE_INCIDENCIA_PROTECT_MONTHS,
        cursor_advanced: Boolean(cursor),
        note:
          "Conversaciones sin booking_id: vínculo por par cliente/proveedor. Sin reserva conjunta → fallback por antigüedad del último mensaje.",
      },
    };
  }

  const { error: updErr } = await admin
    .from("messages")
    .update({ content: MSG_PLACEHOLDER })
    .in("id", ids);
  if (updErr) throw updErr;
  return {
    dryRun: false,
    affected: ids.length,
    status: "ok",
    details: {
      cutoff,
      action: "anonymized",
      scanned,
      pages,
      skipped_incidencia_or_active: skippedProtected,
      by_booking_end: bookingEndMode,
      by_message_age_fallback: fallbackMode,
    },
  };
}

/**
 * Textos de incidencias de reserva (bookings): limpia comentario_problema
 * y resolucion_nota 12 meses después de resolucion_at.
 * NO borra la reserva ni importes. Excepción documentada a
 * RETENTION_UNTOUCHABLE_TABLES (solo UPDATE de columnas de texto).
 */
export async function jobBookingIncidenciaTexts(admin, dryRun) {
  // No llamar assertRetentionSafe(["bookings"]): solo scrub de textos.
  const { days, result } = daysOrSkip("BOOKING_INCIDENCIA_TEXT_DAYS");
  if (result) return result;

  const cutoff = cutoffIsoFromDays(days);
  const { data, error } = await admin
    .from("bookings")
    .select(
      "id, estado, resolucion_at, comentario_problema, resolucion_nota",
    )
    .eq("estado", "incidencia_resuelta")
    .not("resolucion_at", "is", null)
    .lt("resolucion_at", cutoff)
    .or("comentario_problema.not.is.null,resolucion_nota.not.is.null")
    .order("resolucion_at", { ascending: true })
    .limit(RETENTION_BATCH_SIZE);
  if (error) throw error;

  const rows = (data || []).filter((b) =>
    isBookingIncidenciaTextEligibleForScrub(b, cutoff),
  );
  const ids = rows.map((r) => r.id).filter(Boolean);

  if (dryRun || ids.length === 0) {
    return {
      dryRun,
      affected: ids.length,
      status: "ok",
      details: {
        cutoff,
        action: dryRun ? "would_scrub_texts" : "none",
        columns: ["comentario_problema", "resolucion_nota"],
        sample_ids: ids.slice(0, 10),
      },
    };
  }

  const { error: updErr } = await admin
    .from("bookings")
    .update({
      comentario_problema: null,
      resolucion_nota: null,
    })
    .in("id", ids)
    .eq("estado", "incidencia_resuelta");
  if (updErr) throw updErr;

  return {
    dryRun: false,
    affected: ids.length,
    status: "ok",
    details: {
      cutoff,
      action: "scrubbed_texts",
      columns: ["comentario_problema", "resolucion_nota"],
    },
  };
}

/**
 * Favoritos antiguos → DELETE (PK compuesta cliente_id+proveedor_id)
 */
export async function jobFavoritos(admin, dryRun) {
  assertRetentionSafe(["favoritos"]);
  const { days, result } = daysOrSkip("FAVORITOS_DAYS");
  if (result) return result;

  const cutoff = cutoffIsoFromDays(days);
  const { data, error } = await admin
    .from("favoritos")
    .select("cliente_id, proveedor_id")
    .lt("created_at", cutoff)
    .limit(RETENTION_BATCH_SIZE);
  if (error) {
    console.warn("[retention] favoritos error:", error.message);
    return {
      dryRun,
      affected: 0,
      status: "error",
      error: error.message,
    };
  }
  const rows = data || [];

  if (dryRun || rows.length === 0) {
    return {
      dryRun,
      affected: rows.length,
      status: "ok",
      details: { cutoff, action: dryRun ? "would_delete" : "none" },
    };
  }

  let deleted = 0;
  for (const row of rows) {
    const { error: delErr } = await admin
      .from("favoritos")
      .delete()
      .eq("cliente_id", row.cliente_id)
      .eq("proveedor_id", row.proveedor_id);
    if (delErr) {
      console.error("[retention] favoritos delete:", delErr.message);
    } else {
      deleted += 1;
    }
  }
  return {
    dryRun: false,
    affected: deleted,
    status: "ok",
    details: { cutoff, action: "deleted" },
  };
}

/**
 * Referencias pendientes → DELETE (PII de terceros)
 */
export async function jobReferenciasPending(admin, dryRun) {
  assertRetentionSafe(["referencias"]);
  const { days, result } = daysOrSkip("REFERENCIAS_PENDING_DAYS");
  if (result) return result;

  const cutoff = cutoffIsoFromDays(days);
  const ids = await selectIds(admin, "referencias", (q) =>
    q.eq("estado", "pendiente").lt("created_at", cutoff),
  );

  if (dryRun || ids.length === 0) {
    return {
      dryRun,
      affected: ids.length,
      status: "ok",
      details: { cutoff, action: dryRun ? "would_delete" : "none" },
    };
  }

  const { error } = await admin.from("referencias").delete().in("id", ids);
  if (error) throw error;
  return {
    dryRun: false,
    affected: ids.length,
    status: "ok",
    details: { cutoff, action: "deleted" },
  };
}

/**
 * Fotos de servicios pausados antiguos → borrar Storage + limpiar fotos en BD
 */
export async function jobServicePhotosOrphan(admin, dryRun) {
  assertRetentionSafe(["services"]);
  const { days, result } = daysOrSkip("SERVICE_PHOTOS_ORPHAN_DAYS");
  if (result) return result;

  const cutoff = cutoffIsoFromDays(days);
  const { data: services, error } = await admin
    .from("services")
    .select("id, fotos, foto_url, disponible, updated_at")
    .eq("disponible", false)
    .lt("updated_at", cutoff)
    .limit(RETENTION_BATCH_SIZE);
  if (error) throw error;

  const targets = (services || []).filter((s) => {
    const fotos = Array.isArray(s.fotos) ? s.fotos : [];
    return Boolean(s.foto_url) || fotos.length > 0;
  });

  if (dryRun || targets.length === 0) {
    return {
      dryRun,
      affected: targets.length,
      status: "ok",
      details: {
        cutoff,
        action: dryRun ? "would_clear_photos" : "none",
        service_ids: targets.map((s) => s.id).slice(0, 20),
      },
    };
  }

  let cleared = 0;
  for (const svc of targets) {
    const paths = [];
    const fotoUrlPath = extractMediaStoragePath(svc.foto_url);
    if (fotoUrlPath) paths.push(fotoUrlPath);
    const fotos = Array.isArray(svc.fotos) ? svc.fotos : [];
    for (const f of fotos) {
      const url = typeof f === "string" ? f : f?.url;
      const p = extractMediaStoragePath(url);
      if (p) paths.push(p);
    }
    const unique = [...new Set(paths)];
    if (unique.length > 0) {
      const { error: rmErr } = await admin.storage
        .from(STORAGE_BUCKET_MEDIA)
        .remove(unique);
      if (rmErr) {
        console.error(
          "[retention] storage remove service photos:",
          svc.id,
          rmErr.message,
        );
      }
    }
    const { error: updErr } = await admin
      .from("services")
      .update({ fotos: [], foto_url: null })
      .eq("id", svc.id);
    if (updErr) {
      console.error("[retention] clear service fotos BD:", svc.id, updErr.message);
    } else {
      cleared += 1;
    }
  }

  return {
    dryRun: false,
    affected: cleared,
    status: "ok",
    details: { cutoff, action: "cleared_photos" },
  };
}

async function getLatestInactiveWarning(admin, userId) {
  const { data: prior } = await admin
    .from("email_logs")
    .select("id, enviado_at")
    .eq("user_id", userId)
    .eq("tipo", INACTIVE_WARNING_TIPO)
    .order("enviado_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return prior || null;
}

/**
 * Cuentas inactivas: aviso email (solo si ok) → gracia 14d válida →
 * bloqueos financieros/incidencia/admin → anonimizar+ban.
 * Paginación completa de Auth (no limitada a ~2000).
 */
export async function jobInactiveAccounts(admin, dryRun) {
  assertRetentionSafe([]); // no toca bookings/consents/ledgers
  const { days, result } = daysOrSkip("INACTIVE_ACCOUNT_DAYS");
  if (result) return result;

  const cutoff = cutoffIsoFromDays(days);

  let page = 1;
  const perPage = 100;
  /** @type {Array<{ id: string, email?: string, last_sign_in_at?: string, created_at?: string }>} */
  const inactive = [];
  let scannedUsers = 0;

  while (inactive.length < RETENTION_BATCH_SIZE && page <= INACTIVE_AUTH_MAX_PAGES) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error) throw error;
    const users = data?.users || [];
    if (users.length === 0) break;
    scannedUsers += users.length;

    for (const u of users) {
      if (inactive.length >= RETENTION_BATCH_SIZE) break;
      const email = u.email || "";
      if (email.startsWith("deleted-")) continue;
      if (u.banned_until && new Date(u.banned_until) > new Date()) continue;
      const activity = u.last_sign_in_at || u.created_at;
      if (!activity || new Date(activity) >= new Date(cutoff)) continue;
      inactive.push({
        id: u.id,
        email,
        last_sign_in_at: u.last_sign_in_at,
        created_at: u.created_at,
      });
    }

    if (users.length < perPage) break;
    page += 1;
  }

  let warned = 0;
  let anonymized = 0;
  let wouldWarn = 0;
  let wouldAnonymize = 0;
  let emailFailed = 0;
  let errors = 0;
  /** @type {Array<{ user_id: string, reason: string }>} */
  const blocked = [];

  for (const u of inactive) {
    const flags = await loadAccountAnonymizeBlockFlags(admin, u.id, u.email);
    const blockReason = getInactiveAnonymizeBlockReason({
      isAdminOrInternal: flags.isAdminOrInternal,
      deuda_pendiente: flags.deuda_pendiente,
      saldo_pendiente_transferir: flags.saldo_pendiente_transferir,
      credito_disponible: flags.credito_disponible,
      hasPendingOrFailedRefund: flags.hasPendingOrFailedRefund,
      hasOpenIncidencia: flags.hasOpenIncidencia,
    });

    // Admins/internas: nunca avisar ni anonimizar
    if (blockReason === "admin_or_internal") {
      blocked.push({ user_id: u.id, reason: blockReason });
      continue;
    }

    const prior = await getLatestInactiveWarning(admin, u.id);
    const warnedAt = prior?.enviado_at || null;
    const warningValid = isInactiveWarningStillValid(
      warnedAt,
      u.last_sign_in_at,
    );

    if (!warningValid) {
      if (dryRun) {
        wouldWarn += 1;
        continue;
      }
      try {
        const sendResult = await sendPlatformEmail({
          tipo: INACTIVE_WARNING_TIPO,
          user_id: u.id,
          email: u.email,
          nombre: flags.profile?.nombre || "usuario",
          days,
        });
        if (!shouldMarkInactiveWarning(sendResult)) {
          emailFailed += 1;
          console.error(
            "[retention] inactive warning email failed:",
            u.id,
            sendResult?.error,
          );
          continue;
        }
        const { error: logErr } = await admin.from("email_logs").insert({
          user_id: u.id,
          tipo: INACTIVE_WARNING_TIPO,
          enviado_at: new Date().toISOString(),
        });
        if (logErr) {
          console.error(
            "[retention] inactive warning log insert:",
            u.id,
            logErr.message,
          );
          errors += 1;
          continue;
        }
        warned += 1;
      } catch (err) {
        console.error(
          "[retention] inactive warning:",
          u.id,
          err?.message || err,
        );
        errors += 1;
      }
      continue;
    }

    if (!hasCompletedInactiveGrace(warnedAt)) {
      continue;
    }

    // Bloqueos financieros / incidencia: no anonimizar; registrar motivo
    if (blockReason) {
      blocked.push({ user_id: u.id, reason: blockReason });
      continue;
    }

    if (dryRun) {
      wouldAnonymize += 1;
      continue;
    }

    const exec = await executeAccountAnonymizationAndBan(admin, u.id, {
      motivo: "inactividad",
      email: u.email,
      // Ya evaluado con loadAccountAnonymizeBlockFlags + getInactiveAnonymizeBlockReason.
      skipFinancialBlocks: true,
    });
    if (exec.ok) {
      anonymized += 1;
    } else if (exec.code === "active_bookings") {
      blocked.push({ user_id: u.id, reason: "active_bookings" });
    } else if (exec.code === "account_blocked") {
      blocked.push({ user_id: u.id, reason: exec.reason || "account_blocked" });
    } else {
      console.error("[retention] inactive anonymize:", u.id, exec.error);
      errors += 1;
    }
  }

  const affected = dryRun
    ? wouldWarn + wouldAnonymize
    : anonymized + warned;

  return {
    dryRun,
    affected,
    status: "ok",
    details: {
      cutoff,
      action: dryRun ? "would_warn_or_anonymize" : "warn_or_anonymize",
      scanned_users: scannedUsers,
      auth_pages: page,
      candidates: inactive.length,
      warned,
      anonymized,
      would_warn: wouldWarn,
      would_anonymize: wouldAnonymize,
      email_failed: emailFailed,
      blocked,
      blocked_count: blocked.length,
      errors,
      grace_days: INACTIVE_WARNING_GRACE_DAYS,
      sample_ids: inactive.map((u) => u.id).slice(0, 10),
    },
  };
}

/**
 * Archivo fiscal caducado (conservar_hasta < hoy) → DELETE.
 * Activación: RETENTION.ARCHIVO_FISCAL_DAYS != null (el número solo habilita;
 * la caducidad real está en conservar_hasta = archivado_at + 7 años).
 */
export async function jobArchivoFiscal(admin, dryRun) {
  assertRetentionSafe(["archivo_fiscal"]);
  const { days, result } = daysOrSkip("ARCHIVO_FISCAL_DAYS");
  if (result) return result;

  const today = new Date().toISOString().slice(0, 10);
  const { data, error } = await admin
    .from("archivo_fiscal")
    .select("id, user_id, conservar_hasta, motivo")
    .lt("conservar_hasta", today)
    .order("conservar_hasta", { ascending: true })
    .limit(RETENTION_BATCH_SIZE);
  if (error) throw error;

  const rows = data || [];
  const ids = rows.map((r) => r.id).filter(Boolean);

  if (dryRun || ids.length === 0) {
    return {
      dryRun,
      affected: ids.length,
      status: "ok",
      details: {
        today,
        enable_flag_days: days,
        action: dryRun ? "would_delete" : "none",
        sample_user_ids: rows.map((r) => r.user_id).slice(0, 10),
      },
    };
  }

  const { error: delErr } = await admin
    .from("archivo_fiscal")
    .delete()
    .in("id", ids);
  if (delErr) throw delErr;
  return {
    dryRun: false,
    affected: ids.length,
    status: "ok",
    details: { today, enable_flag_days: days, action: "deleted" },
  };
}
