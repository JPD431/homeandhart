import { runActualizarEstados } from "@/app/lib/cron/actualizar-estados";
import { runCalcularRespuesta } from "@/app/lib/cron/calcular-respuesta";
import { runCertSexualesCaducidad } from "@/app/lib/cron/cert-sexuales-caducidad";
import { runEmailSequences } from "@/app/lib/cron/email-sequences";
import { runExpirarPendientes } from "@/app/lib/cron/expirar-pendientes";
import { runCancelHoldsHuerfanos } from "@/app/lib/cron/holds-huerfanos";
import { runReembolsosPendientesCron } from "@/app/lib/cron/reembolsos-pendientes";
import { runReferidosPremiosCron } from "@/app/lib/cron/referidos-premios";
import { runReferidosCuposCaducidadCron } from "@/app/lib/cron/referidos-cupos-caducidad";
import { runSaludCuidadoPurgaCron } from "@/app/lib/cron/salud-purga";
import { runConservacionPurgaCron } from "@/app/lib/cron/conservacion-purga";
import { runAntifraudePurgaCron } from "@/app/lib/cron/antifraude-purga";
import { runCookiesPurgaCron } from "@/app/lib/cron/cookies-purga";
import { runAccountDeletionRequestsCron } from "@/app/lib/cron/account-deletion-requests";
import { pingRedisKeepalive } from "@/app/lib/rate-limit";

async function runTask(name, fn) {
  try {
    const result = await fn();
    return { status: "ok", result };
  } catch (err) {
    console.error(`[cron/diario] ${name} failed:`, err.message ?? err);
    return { status: "error", error: err.message || String(err) };
  }
}

/**
 * Misma lógica que GET /api/cron/diario (Vercel cron + disparo manual admin).
 */
export async function runCronDiario() {
  const startedAt = new Date().toISOString();

  const actualizar_estados = await runTask(
    "actualizar-estados",
    runActualizarEstados,
  );
  const calcular_respuesta = await runTask(
    "calcular-respuesta",
    runCalcularRespuesta,
  );
  const email_sequences = await runTask("email-sequences", runEmailSequences);
  const holds_huerfanos = await runTask(
    "holds-huerfanos",
    runCancelHoldsHuerfanos,
  );
  const expirar_pendientes = await runTask(
    "expirar-pendientes",
    runExpirarPendientes,
  );
  const cert_sexuales_caducidad = await runTask(
    "cert-sexuales-caducidad",
    runCertSexualesCaducidad,
  );
  const reembolsos_pendientes = await runTask(
    "reembolsos-pendientes",
    runReembolsosPendientesCron,
  );
  const referidos_premios = await runTask(
    "referidos-premios",
    runReferidosPremiosCron,
  );
  const referidos_cupos_caducidad = await runTask(
    "referidos-cupos-caducidad",
    runReferidosCuposCaducidadCron,
  );
  const salud_cuidado_purga = await runTask(
    "salud-cuidado-purga",
    runSaludCuidadoPurgaCron,
  );
  const conservacion_purga = await runTask(
    "conservacion-purga",
    runConservacionPurgaCron,
  );
  const antifraude_purga = await runTask(
    "antifraude-purga",
    runAntifraudePurgaCron,
  );
  const cookies_purga = await runTask("cookies-purga", runCookiesPurgaCron);
  const account_deletion_requests = await runTask(
    "account-deletion-requests",
    runAccountDeletionRequestsCron,
  );

  // Keepalive Upstash: no forma parte del success de los jobs de negocio.
  let keepalive = { ok: true, skipped: true };
  try {
    keepalive = await pingRedisKeepalive();
  } catch (err) {
    console.error(
      "[cron/diario] keepalive unexpected:",
      err?.message || err,
    );
    keepalive = { ok: false, error: err?.message || String(err) };
  }

  const tasks = {
    actualizar_estados,
    calcular_respuesta,
    email_sequences,
    holds_huerfanos,
    expirar_pendientes,
    cert_sexuales_caducidad,
    reembolsos_pendientes,
    referidos_premios,
    referidos_cupos_caducidad,
    salud_cuidado_purga,
    conservacion_purga,
    antifraude_purga,
    cookies_purga,
    account_deletion_requests,
  };

  const allOk = Object.values(tasks).every((t) => taskSucceeded(t));

  return {
    success: allOk,
    started_at: startedAt,
    finished_at: new Date().toISOString(),
    tasks,
    keepalive,
    summary: buildCronSummary(tasks),
  };
}

/** true solo si la tarea no falló y no reporta errores parciales. */
export function taskSucceeded(task) {
  if (!task || task.status !== "ok") return false;
  const errors = task.result?.errors ?? task.result?.stats?.errors;
  if (Array.isArray(errors) && errors.length > 0) return false;
  return true;
}

export function buildCronSummary(tasks) {
  const parts = [];
  const ae = tasks.actualizar_estados;
  const es = tasks.email_sequences;
  const cr = tasks.calcular_respuesta;
  const hh = tasks.holds_huerfanos;
  const ep = tasks.expirar_pendientes;
  const cs = tasks.cert_sexuales_caducidad;
  const rp = tasks.reembolsos_pendientes;
  const refp = tasks.referidos_premios;
  const refc = tasks.referidos_cupos_caducidad;
  const scp = tasks.salud_cuidado_purga;
  const cns = tasks.conservacion_purga;
  const afp = tasks.antifraude_purga;
  const ckp = tasks.cookies_purga;
  const adr = tasks.account_deletion_requests;

  if (ae?.status === "ok" && ae.result) {
    const { iniciadas = 0, completadas = 0, liberadas = 0 } = ae.result;
    parts.push(
      `${completadas} reservas completadas`,
      `${iniciadas} iniciadas`,
      `${liberadas} pagos liberados`,
    );
  } else if (ae?.status === "error") {
    parts.push(`actualizar-estados: error (${ae.error})`);
  }

  if (es?.status === "ok" && es.result?.stats) {
    const stats = es.result.stats;
    let emails = 0;
    for (const [key, value] of Object.entries(stats)) {
      if (key === "errors" || typeof value !== "number") continue;
      emails += value;
    }
    parts.push(`${emails} emails de secuencia`);
    if (Array.isArray(stats.errors) && stats.errors.length > 0) {
      parts.push(`${stats.errors.length} errores de email`);
    }
  } else if (es?.status === "error") {
    parts.push(`email-sequences: error (${es.error})`);
  }

  if (cr?.status === "error") {
    parts.push(`calcular-respuesta: error (${cr.error})`);
  } else if (cr?.status === "ok") {
    parts.push("tiempos de respuesta actualizados");
  }

  if (hh?.status === "ok" && hh.result) {
    parts.push(`${hh.result.canceled ?? 0} holds huérfanos cancelados`);
  } else if (hh?.status === "error") {
    parts.push(`holds-huerfanos: error (${hh.error})`);
  }

  if (ep?.status === "ok" && ep.result) {
    const {
      scanned = 0,
      expired = 0,
      skipped = 0,
      reverted = 0,
      errors = [],
    } = ep.result;
    parts.push(
      `expirar-pendientes: ${scanned} revisadas, ${expired} expiradas, ${skipped} saltadas, ${reverted} revertidas`,
    );
    if (Array.isArray(errors) && errors.length > 0) {
      const detail = errors.slice(0, 5).join("; ");
      parts.push(
        `${errors.length} error${errors.length === 1 ? "" : "es"} al expirar: ${detail}`,
      );
    }
  } else if (ep?.status === "error") {
    parts.push(`expirar-pendientes: error (${ep.error})`);
  }

  if (cs?.status === "ok" && cs.result) {
    const {
      scanned = 0,
      aviso30 = 0,
      aviso7 = 0,
      caducados = 0,
      paused = 0,
      support_sent = false,
      errors = [],
    } = cs.result;
    parts.push(
      `cert-sexuales: ${scanned} revisados, ${aviso30} aviso30, ${aviso7} aviso7, ${caducados} caducados, ${paused} anuncios pausados${support_sent ? ", resumen soporte" : ""}`,
    );
    if (Array.isArray(errors) && errors.length > 0) {
      parts.push(
        `${errors.length} error${errors.length === 1 ? "" : "es"} cert-sexuales: ${errors.slice(0, 3).join("; ")}`,
      );
    }
  } else if (cs?.status === "error") {
    parts.push(`cert-sexuales-caducidad: error (${cs.error})`);
  }

  if (rp?.status === "ok" && rp.result) {
    const {
      scanned = 0,
      retried = 0,
      completed = 0,
      failed = 0,
      alerted_10d = 0,
      errors = [],
    } = rp.result;
    parts.push(
      `reembolsos: ${scanned} pendientes, ${retried} reintentos, ${completed} ok, ${failed} fallidos, ${alerted_10d} avisos 10d`,
    );
    if (Array.isArray(errors) && errors.length > 0) {
      parts.push(
        `${errors.length} error${errors.length === 1 ? "" : "es"} reembolsos: ${errors.slice(0, 3).join("; ")}`,
      );
    }
  } else if (rp?.status === "error") {
    parts.push(`reembolsos-pendientes: error (${rp.error})`);
  }

  if (refp?.status === "ok" && refp.result) {
    const {
      scanned = 0,
      rewarded = 0,
      waiting = 0,
      denied = 0,
      errors = [],
    } = refp.result;
    parts.push(
      `referidos: ${scanned} revisados, ${rewarded} premiados, ${waiting} en espera 72h, ${denied} denegados`,
    );
    if (Array.isArray(errors) && errors.length > 0) {
      parts.push(
        `${errors.length} error${errors.length === 1 ? "" : "es"} referidos: ${errors.slice(0, 3).join("; ")}`,
      );
    }
  } else if (refp?.status === "error") {
    parts.push(`referidos-premios: error (${refp.error})`);
  }

  if (refc?.status === "ok" && refc.result) {
    const {
      scanned_expire = 0,
      expired = 0,
      scanned_aviso = 0,
      avisos = 0,
      errors = [],
    } = refc.result;
    parts.push(
      `referidos-cupos: ${expired}/${scanned_expire} caducados, ${avisos}/${scanned_aviso} avisos 30d`,
    );
    if (Array.isArray(errors) && errors.length > 0) {
      parts.push(
        `${errors.length} error${errors.length === 1 ? "" : "es"} referidos-cupos: ${errors.slice(0, 3).join("; ")}`,
      );
    }
  } else if (refc?.status === "error") {
    parts.push(`referidos-cupos-caducidad: error (${refc.error})`);
  }

  if (scp?.status === "ok" && scp.result) {
    const {
      scanned = 0,
      deleted = 0,
      deleted_estado = 0,
      deleted_age = 0,
      errors = [],
    } = scp.result;
    parts.push(
      `salud-cuidado: ${deleted}/${scanned} borradas (${deleted_estado} estado, ${deleted_age} antigüedad)`,
    );
    if (Array.isArray(errors) && errors.length > 0) {
      parts.push(
        `${errors.length} error${errors.length === 1 ? "" : "es"} salud-cuidado: ${errors.slice(0, 3).join("; ")}`,
      );
    }
  } else if (scp?.status === "error") {
    parts.push(`salud-cuidado-purga: error (${scp.error})`);
  }

  if (cns?.status === "ok" && cns.result) {
    const {
      scanned = 0,
      would_delete = 0,
      deleted = 0,
      dry_run = false,
      errors = [],
    } = cns.result;
    parts.push(
      dry_run
        ? `conservacion: dry-run ${would_delete}/${scanned} a borrar`
        : `conservacion: ${deleted}/${scanned} borradas`,
    );
    if (Array.isArray(errors) && errors.length > 0) {
      parts.push(
        `${errors.length} error${errors.length === 1 ? "" : "es"} conservacion: ${errors.slice(0, 3).join("; ")}`,
      );
    }
  } else if (cns?.status === "error") {
    parts.push(`conservacion-purga: error (${cns.error})`);
  }

  if (afp?.status === "ok" && afp.result) {
    const {
      scanned = 0,
      would_delete = 0,
      deleted = 0,
      dry_run = false,
      errors = [],
    } = afp.result;
    parts.push(
      dry_run
        ? `antifraude: dry-run ${would_delete}/${scanned} a borrar`
        : `antifraude: ${deleted}/${scanned} borradas`,
    );
    if (Array.isArray(errors) && errors.length > 0) {
      parts.push(
        `${errors.length} error${errors.length === 1 ? "" : "es"} antifraude: ${errors.slice(0, 3).join("; ")}`,
      );
    }
  } else if (afp?.status === "error") {
    parts.push(`antifraude-purga: error (${afp.error})`);
  }

  if (ckp?.status === "ok" && ckp.result) {
    const {
      scanned = 0,
      would_delete = 0,
      deleted = 0,
      dry_run = false,
      errors = [],
    } = ckp.result;
    parts.push(
      dry_run
        ? `cookies: dry-run ${would_delete}/${scanned} a borrar`
        : `cookies: ${deleted}/${scanned} borradas`,
    );
    if (Array.isArray(errors) && errors.length > 0) {
      parts.push(
        `${errors.length} error${errors.length === 1 ? "" : "es"} cookies: ${errors.slice(0, 3).join("; ")}`,
      );
    }
  } else if (ckp?.status === "error") {
    parts.push(`cookies-purga: error (${ckp.error})`);
  }

  if (adr?.status === "ok" && adr.result) {
    const {
      scanned = 0,
      marked_ready = 0,
      still_blocked = 0,
      overdue_warned = 0,
      overdue_scanned = 0,
      errors = [],
    } = adr.result;
    parts.push(
      `cierre-cuenta: ${marked_ready}/${scanned} listas, ${still_blocked} bloqueadas, ${overdue_warned}/${overdue_scanned} avisos plazo`,
    );
    if (Array.isArray(errors) && errors.length > 0) {
      parts.push(
        `${errors.length} error${errors.length === 1 ? "" : "es"} cierre-cuenta: ${errors.slice(0, 3).join("; ")}`,
      );
    }
  } else if (adr?.status === "error") {
    parts.push(`account-deletion-requests: error (${adr.error})`);
  }

  return parts.length > 0
    ? parts.join(" · ")
    : "Cron ejecutado correctamente";
}
