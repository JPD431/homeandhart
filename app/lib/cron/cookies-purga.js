import { createClient as createServiceClient } from "@supabase/supabase-js";
import { addMonthsUtc } from "@/app/lib/conservacion";
import { COOKIE_CONSENT_MAX_MONTHS } from "@/app/lib/cookie-notice";
import { CONSERVACION_PURGA_ACTIVA } from "@/app/lib/retention-policy";

const BATCH_SIZE = 200;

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
 * Purga filas de cookie_consent_log con decided_at de hace más de 24 meses.
 * La query solo trae vencidas → tras borrar no avanzar offset (el rango se compacta).
 * Dry-run cuando CONSERVACION_PURGA_ACTIVA=false.
 *
 * @param {{
 *   supabaseAdmin?: import("@supabase/supabase-js").SupabaseClient,
 *   now?: Date|string|number,
 *   activa?: boolean,
 * }} [opts]
 */
export async function runCookiesPurgaCron(opts = {}) {
  const admin = opts.supabaseAdmin || getAdmin();
  const now = opts.now ? new Date(opts.now) : new Date();
  const activa =
    typeof opts.activa === "boolean" ? opts.activa : CONSERVACION_PURGA_ACTIVA;

  const cutoff = addMonthsUtc(now, -COOKIE_CONSENT_MAX_MONTHS);
  const cutoffIso = cutoff.toISOString();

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

  let offset = 0;
  for (let guard = 0; guard < 100; guard += 1) {
    const { data: rows, error } = await admin
      .from("cookie_consent_log")
      .select("id, decided_at")
      .lt("decided_at", cutoffIso)
      .order("id", { ascending: true })
      .range(offset, offset + BATCH_SIZE - 1);

    if (error) {
      stats.errors.push(`list: ${error.message}`);
      break;
    }

    const batch = rows || [];
    if (batch.length === 0) break;

    stats.scanned += batch.length;
    const ids = batch.map((row) => row.id).filter(Boolean);
    stats.would_delete += ids.length;

    if (ids.length > 0 && activa) {
      const { data: deleted, error: delError } = await admin
        .from("cookie_consent_log")
        .delete()
        .in("id", ids)
        .select("id");

      if (delError) {
        stats.errors.push(`delete: ${delError.message}`);
        break;
      }
      stats.deleted += (deleted || []).length;
      // Solo vencidas en el lote: al borrar el rango se compacta → no avanzar.
    } else {
      offset += BATCH_SIZE;
    }

    if (batch.length < BATCH_SIZE) break;
  }

  return stats;
}
