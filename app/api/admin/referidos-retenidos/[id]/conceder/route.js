import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/auth/requireAdmin";
import { resolverPremioRetenidoConceder } from "@/app/lib/referidos";
import { MOTIVO_TOPE_ANUAL } from "@/app/lib/referidos-core";

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
);

/**
 * POST /api/admin/referidos-retenidos/[id]/conceder
 */
export async function POST(_request, context) {
  const admin = await getAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  }

  const params = await context.params;
  const id = typeof params?.id === "string" ? params.id.trim() : "";
  if (!id) {
    return NextResponse.json({ error: "Falta id" }, { status: 400 });
  }

  const result = await resolverPremioRetenidoConceder(
    supabaseAdmin,
    id,
    admin.id,
  );

  if (!result.ok) {
    if (result.reason === MOTIVO_TOPE_ANUAL) {
      return NextResponse.json(
        {
          error:
            "El referidor ya alcanzó el tope de 8 premios en 12 meses. No se puede conceder.",
          reason: MOTIVO_TOPE_ANUAL,
        },
        { status: 409 },
      );
    }
    if (result.reason === "not_found") {
      return NextResponse.json(
        { error: "Premio retenido no encontrado o ya resuelto." },
        { status: 404 },
      );
    }
    return NextResponse.json(
      { error: "No se pudo conceder el premio.", reason: result.reason },
      { status: 400 },
    );
  }

  return NextResponse.json({ success: true, referidorId: result.referidorId });
}
