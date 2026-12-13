import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/auth/requireAdmin";
import { resolverPremioRetenidoDenegar } from "@/app/lib/referidos";

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
);

/**
 * POST /api/admin/referidos-retenidos/[id]/denegar
 * Body opcional: { motivo?: string }
 */
export async function POST(request, context) {
  const admin = await getAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  }

  const params = await context.params;
  const id = typeof params?.id === "string" ? params.id.trim() : "";
  if (!id) {
    return NextResponse.json({ error: "Falta id" }, { status: 400 });
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const result = await resolverPremioRetenidoDenegar(
    supabaseAdmin,
    id,
    admin.id,
    { motivo: body.motivo },
  );

  if (!result.ok) {
    if (result.reason === "not_found") {
      return NextResponse.json(
        { error: "Premio retenido no encontrado o ya resuelto." },
        { status: 404 },
      );
    }
    return NextResponse.json(
      { error: "No se pudo denegar el premio.", reason: result.reason },
      { status: 400 },
    );
  }

  return NextResponse.json({ success: true });
}
