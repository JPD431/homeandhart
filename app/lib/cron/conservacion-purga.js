import { createClient as createServiceClient } from "@supabase/supabase-js";
import { isConsentConservacionExpired, utcDateIso } from "@/app/lib/conservacion";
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
 * Purga filas de user_consents con conservar_hasta &lt; hoy (prueba de aceptación vencida).
 *
 * EXCEPCIÓN explícita a RETENTION_UNTOUCHABLE_TABLES (user_consents): el job genérico
 * de retención NUNCA toca user_consents; esta purga es el único camino documentado
 * para borrar filas caducadas tras el cierre de cuenta (+5 años).
 *
 * Con CONSERVACION_PURGA_ACTIVA=false solo cuenta (dry run). Idempotente, por lotes.
 *
 * @param {{
 *   supabaseAdmin?: import("@supabase/supabase-js").SupabaseClient,
 *   now?: Date|string|number,
 *   activa?: boolean,
 * }} [opts]
 */
export async function runConservacionPurgaCron(opts = {}) {
  const admin = opts.supabaseAdmin || getAdmin();
  const now = opts.now ? new Date(opts.now) : new Date();
  const activa =
    typeof opts.activa === "boolean" ? opts.activa : CONSERVACION_PURGA_ACTIVA;
  const todayIso = utcDateIso(now);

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
      .from("user_consents")
      .select("id, conservar_hasta")
      .not("conservar_hasta", "is", null)
      .lt("conservar_hasta", todayIso)
      .order("id", { ascending: true })
      .range(offset, offset + BATCH_SIZE - 1);

    if (error) {
      stats.errors.push(`list: ${error.message}`);
      break;
    }

    const batch = rows || [];
    if (batch.length === 0) break;

    stats.scanned += batch.length;
    const ids = batch
      .filter((row) => isConsentConservacionExpired(row, now))
      .map((row) => row.id)
      .filter(Boolean);

    stats.would_delete += ids.length;

    if (ids.length > 0 && activa) {
      const { data: deleted, error: delError } = await admin
        .from("user_consents")
        .delete()
        .in("id", ids)
        .select("id");

      if (delError) {
        stats.errors.push(`delete: ${delError.message}`);
        break;
      }
      stats.deleted += (deleted || []).length;
      // Tras borrar, el rango se compacta: no avanzar offset.
    } else {
      offset += BATCH_SIZE;
    }

    if (batch.length < BATCH_SIZE) break;
  }

  return stats;
}
