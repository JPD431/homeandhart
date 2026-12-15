import { createClient as createServiceClient } from "@supabase/supabase-js";
import {
  computeAntifraudeAnchorAt,
  shouldPurgeAntifraudeFingerprint,
} from "@/app/lib/conservacion";
import { CONSERVACION_PURGA_ACTIVA } from "@/app/lib/retention-policy";

const BATCH_SIZE = 100;

function getAdmin() {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    return null;
  }
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

/**
 * Carga logs de premios en los que participó el usuario (referidor o referido).
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {string} userId
 */
async function loadPremioLogsForUser(admin, userId) {
  const [asReferido, asReferidor] = await Promise.all([
    admin
      .from("referidos_premios_log")
      .select("id, resultado, resolucion, resuelto_at, created_at")
      .eq("referido_id", userId),
    admin
      .from("referidos_premios_log")
      .select("id, resultado, resolucion, resuelto_at, created_at")
      .eq("referidor_id", userId),
  ]);

  if (asReferido.error) throw new Error(`premios referido: ${asReferido.error.message}`);
  if (asReferidor.error) {
    throw new Error(`premios referidor: ${asReferidor.error.message}`);
  }

  const byId = new Map();
  for (const row of [...(asReferido.data || []), ...(asReferidor.data || [])]) {
    byId.set(row.id, row);
  }
  return [...byId.values()];
}

/**
 * Purga huellas de user_card_fingerprints 12 meses tras el último premio
 * concedido/denegado (o 12 meses desde created_at si no hay premio).
 *
 * IP de registro y teléfono NO se almacenan aparte para antifraude:
 * se leen en caliente de user_consents (registro) y profiles.telefono.
 * Esas fuentes siguen sus propios plazos (conservacion-purga / anonimización).
 *
 * Con CONSERVACION_PURGA_ACTIVA=false solo cuenta (dry run). Idempotente, por lotes.
 *
 * @param {{
 *   supabaseAdmin?: import("@supabase/supabase-js").SupabaseClient,
 *   now?: Date|string|number,
 *   activa?: boolean,
 * }} [opts]
 */
export async function runAntifraudePurgaCron(opts = {}) {
  const admin = opts.supabaseAdmin || getAdmin();
  const now = opts.now ? new Date(opts.now) : new Date();
  const activa =
    typeof opts.activa === "boolean" ? opts.activa : CONSERVACION_PURGA_ACTIVA;

  const stats = {
    scanned: 0,
    would_delete: 0,
    deleted: 0,
    dry_run: !activa,
    errors: [],
  };

  if (!admin) {
    stats.errors.push("missing_supabase_admin");
    return stats;
  }

  /** @type {Map<string, object[]>} */
  const logsCache = new Map();

  let offset = 0;
  for (let guard = 0; guard < 100; guard += 1) {
    const { data: rows, error } = await admin
      .from("user_card_fingerprints")
      .select("id, user_id, created_at")
      .order("id", { ascending: true })
      .range(offset, offset + BATCH_SIZE - 1);

    if (error) {
      stats.errors.push(`list: ${error.message}`);
      break;
    }

    const batch = rows || [];
    if (batch.length === 0) break;

    stats.scanned += batch.length;
    /** @type {string[]} */
    const toDelete = [];

    for (const row of batch) {
      try {
        let logs = logsCache.get(row.user_id);
        if (!logs) {
          logs = await loadPremioLogsForUser(admin, row.user_id);
          logsCache.set(row.user_id, logs);
        }
        const anchor = computeAntifraudeAnchorAt({
          fingerprintCreatedAt: row.created_at,
          premioLogs: logs,
        });
        if (shouldPurgeAntifraudeFingerprint(anchor, now)) {
          toDelete.push(row.id);
        }
      } catch (err) {
        stats.errors.push(
          `user ${row.user_id}: ${err?.message || String(err)}`,
        );
      }
    }

    stats.would_delete += toDelete.length;

    if (toDelete.length > 0 && activa) {
      const { data: deleted, error: delError } = await admin
        .from("user_card_fingerprints")
        .delete()
        .in("id", toDelete)
        .select("id");

      if (delError) {
        stats.errors.push(`delete: ${delError.message}`);
        break;
      }
      const deletedCount = (deleted || []).length;
      stats.deleted += deletedCount;
      // Las no vencidas siguen en el rango: avanzar para no releerlas
      // (si no, el job se atasca releyendo el mismo lote).
      offset += Math.max(0, batch.length - deletedCount);
    } else {
      offset += BATCH_SIZE;
    }

    if (batch.length < BATCH_SIZE) break;
  }

  return stats;
}
