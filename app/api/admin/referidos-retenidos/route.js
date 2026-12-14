import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/auth/requireAdmin";

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
);

/**
 * GET /api/admin/referidos-retenidos
 * Lista premios retenidos pendientes + premios a revisar (cupo ya usado).
 */
export async function GET() {
  const admin = await getAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  }

  const { data: retenidos, error: errRet } = await supabaseAdmin
    .from("referidos_premios_log")
    .select(
      "id, referido_id, referidor_id, booking_id, motivo, senales, created_at, resultado, resuelto_motivo",
    )
    .eq("resultado", "retenido")
    .is("resuelto_at", null)
    .order("created_at", { ascending: false })
    .limit(100);

  if (errRet) {
    return NextResponse.json({ error: errRet.message }, { status: 500 });
  }

  const { data: revisiones, error: errRev } = await supabaseAdmin
    .from("referidos_premios_log")
    .select(
      "id, referido_id, referidor_id, booking_id, motivo, senales, created_at, resultado, resuelto_motivo",
    )
    .eq("resultado", "revision")
    .is("resuelto_at", null)
    .order("created_at", { ascending: false })
    .limit(100);

  if (errRev) {
    return NextResponse.json({ error: errRev.message }, { status: 500 });
  }

  const rows = [...(retenidos || []), ...(revisiones || [])].sort(
    (a, b) => new Date(b.created_at) - new Date(a.created_at),
  );

  const profileIds = [
    ...new Set(
      rows.flatMap((r) => [r.referido_id, r.referidor_id]).filter(Boolean),
    ),
  ];

  let profilesById = {};
  if (profileIds.length) {
    const { data: profiles } = await supabaseAdmin
      .from("profiles")
      .select("id, nombre, apellido, role, telefono")
      .in("id", profileIds);
    profilesById = Object.fromEntries(
      (profiles || []).map((p) => [p.id, p]),
    );
  }

  const items = rows.map((r) => ({
    ...r,
    tipo_cola: r.resultado === "revision" ? "revision" : "retenido",
    referidor: profilesById[r.referidor_id] || null,
    referido: profilesById[r.referido_id] || null,
  }));

  const retenidosCount = items.filter((i) => i.tipo_cola === "retenido").length;
  const revisionCount = items.filter((i) => i.tipo_cola === "revision").length;

  return NextResponse.json({
    items,
    meta: {
      total: items.length,
      retenidos: retenidosCount,
      revision: revisionCount,
    },
  });
}
