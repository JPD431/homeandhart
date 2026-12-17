import { createClient as createServiceClient } from "@supabase/supabase-js";
import {
  markReadyAccountDeletionRequests,
  notifyOverdueAccountDeletionRequests,
} from "@/app/lib/account-deletion-requests";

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

function isMissingTableError(err) {
  const msg = String(err?.message || err || "").toLowerCase();
  const code = String(err?.code || "");
  return (
    code === "42P01" ||
    msg.includes("does not exist") ||
    msg.includes("account_deletion_requests")
  );
}

/**
 * Cron diario: marca solicitudes listas para revisar + aviso de plazo (25 días).
 * Nunca cierra cuentas. Si falta la tabla o falla la consulta, registra el error
 * y no propaga (el diario sigue con el resto de tareas).
 *
 * @param {{
 *   supabaseAdmin?: import("@supabase/supabase-js").SupabaseClient,
 *   now?: Date|string|number,
 * }} [opts]
 */
export async function runAccountDeletionRequestsCron(opts = {}) {
  const admin = opts.supabaseAdmin || getAdmin();
  const now = opts.now ? new Date(opts.now) : new Date();

  const stats = {
    scanned: 0,
    marked_ready: 0,
    still_blocked: 0,
    overdue_warned: 0,
    overdue_scanned: 0,
    errors: [],
  };

  if (!admin) {
    stats.errors.push("missing_supabase_admin");
    return stats;
  }

  try {
    const ready = await markReadyAccountDeletionRequests(admin, { now });
    stats.scanned = ready.scanned ?? 0;
    stats.marked_ready = ready.marked_ready ?? 0;
    stats.still_blocked = ready.still_blocked ?? 0;
    if (Array.isArray(ready.errors) && ready.errors.length) {
      stats.errors.push(...ready.errors);
    }
  } catch (err) {
    const msg = err?.message || String(err);
    if (isMissingTableError(err)) {
      stats.errors.push(`table_missing_or_unavailable: ${msg}`);
    } else {
      stats.errors.push(`mark_ready: ${msg}`);
    }
    console.error("[cron/account-deletion-requests] mark_ready:", msg);
  }

  try {
    const overdue = await notifyOverdueAccountDeletionRequests(admin, { now });
    stats.overdue_scanned = overdue.scanned ?? 0;
    stats.overdue_warned = overdue.warned ?? 0;
    if (Array.isArray(overdue.errors) && overdue.errors.length) {
      stats.errors.push(...overdue.errors);
    }
  } catch (err) {
    const msg = err?.message || String(err);
    if (isMissingTableError(err)) {
      stats.errors.push(`table_missing_or_unavailable: ${msg}`);
    } else {
      stats.errors.push(`overdue: ${msg}`);
    }
    console.error("[cron/account-deletion-requests] overdue:", msg);
  }

  return stats;
}
