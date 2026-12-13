import { createClient as createServiceClient } from "@supabase/supabase-js";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";
import { loadProximaCaducidadReferidoCupo } from "@/app/lib/referido-cupos";

const supabaseAdmin = createServiceClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

/**
 * GET /api/referidos/proxima-caducidad
 * Próxima caduca_at de cupos de referido disponibles del usuario autenticado.
 */
export async function GET() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const { data: perfil } = await supabaseAdmin
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  const tipo = perfil?.role === "proveedor" ? "proveedor" : "cliente";
  const caduca_at = await loadProximaCaducidadReferidoCupo(
    supabaseAdmin,
    user.id,
    tipo,
  );

  return NextResponse.json({ caduca_at });
}
