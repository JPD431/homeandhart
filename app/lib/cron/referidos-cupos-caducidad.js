import { createClient as createServiceClient } from "@supabase/supabase-js";
import { isExcludedFromUserEmailSequences } from "@/app/lib/email-sequence-recipients";
import {
  REFERIDO_CUPO_AVISO_DIAS,
  expireReferidoCupo,
} from "@/app/lib/referido-cupos";
import { sendPlatformEmail } from "@/app/lib/send-platform-email";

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

function formatCaducaEs(iso) {
  try {
    const d = new Date(iso);
    const dd = String(d.getUTCDate()).padStart(2, "0");
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
    const yyyy = d.getUTCFullYear();
    return `${dd}/${mm}/${yyyy}`;
  } catch {
    return "";
  }
}

/**
 * Caduca cupos de referido vencidos y avisa 30 días antes.
 */
export async function runReferidosCuposCaducidadCron(opts = {}) {
  const admin = opts.supabaseAdmin || getAdmin();
  const now = opts.now ? new Date(opts.now) : new Date();
  const stats = {
    scanned_expire: 0,
    expired: 0,
    scanned_aviso: 0,
    avisos: 0,
    errors: [],
  };

  if (!admin) {
    stats.errors.push("missing_supabase_admin");
    return stats;
  }

  const nowIso = now.toISOString();

  const { data: toExpire, error: expErr } = await admin
    .from("referido_cupos")
    .select("id")
    .eq("estado", "disponible")
    .lt("caduca_at", nowIso)
    .limit(200);

  if (expErr) {
    stats.errors.push(`expire_list: ${expErr.message}`);
  } else {
    stats.scanned_expire = (toExpire || []).length;
    for (const row of toExpire || []) {
      try {
        const ok = await expireReferidoCupo(admin, row.id);
        if (ok) stats.expired += 1;
      } catch (err) {
        stats.errors.push(`expire:${row.id}: ${err?.message || err}`);
      }
    }
  }

  const limitAviso = new Date(now);
  limitAviso.setUTCDate(limitAviso.getUTCDate() + REFERIDO_CUPO_AVISO_DIAS);

  const { data: toWarn, error: warnErr } = await admin
    .from("referido_cupos")
    .select("id, referidor_id, caduca_at, tipo")
    .eq("estado", "disponible")
    .is("aviso30_at", null)
    .gte("caduca_at", nowIso)
    .lte("caduca_at", limitAviso.toISOString())
    .order("caduca_at", { ascending: true })
    .limit(200);

  if (warnErr) {
    stats.errors.push(`aviso_list: ${warnErr.message}`);
    return stats;
  }

  stats.scanned_aviso = (toWarn || []).length;

  for (const row of toWarn || []) {
    try {
      if (isExcludedFromUserEmailSequences(row.referidor_id)) {
        await admin
          .from("referido_cupos")
          .update({ aviso30_at: nowIso })
          .eq("id", row.id)
          .is("aviso30_at", null);
        continue;
      }

      const { data: claimed, error: claimErr } = await admin
        .from("referido_cupos")
        .update({ aviso30_at: nowIso })
        .eq("id", row.id)
        .eq("estado", "disponible")
        .is("aviso30_at", null)
        .select("id")
        .maybeSingle();

      if (claimErr) {
        stats.errors.push(`aviso_claim:${row.id}: ${claimErr.message}`);
        continue;
      }
      if (!claimed) continue;

      const caducaFmt = formatCaducaEs(row.caduca_at);
      const result = await sendPlatformEmail({
        tipo: "referido_cupo_aviso30",
        user_id: row.referidor_id,
        caduca_at: row.caduca_at,
        caduca_fmt: caducaFmt,
        cupo_id: row.id,
        tipo_cupo: row.tipo,
      });

      if (!result.ok) {
        stats.errors.push(
          `aviso_email:${row.id}: ${result.error || result.status}`,
        );
        await admin
          .from("referido_cupos")
          .update({ aviso30_at: null })
          .eq("id", row.id);
        continue;
      }

      stats.avisos += 1;
    } catch (err) {
      stats.errors.push(`aviso:${row.id}: ${err?.message || err}`);
    }
  }

  return stats;
}
