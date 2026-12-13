import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { isSuspendidoPorCancelaciones } from "@/app/lib/cancelaciones-repetidas-core";
import { countCancelacionesProveedorEnVentana } from "@/app/lib/cancelaciones-repetidas-proveedor";

function getAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createServiceClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/** GET: cancelaciones del proveedor autenticado en 12 meses + suspensión. */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const admin = getAdmin();
  if (!admin) {
    return NextResponse.json({ error: "Servidor no configurado" }, { status: 500 });
  }

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("id, role, suspension_cancelaciones_hasta")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    return NextResponse.json({ error: profileError.message }, { status: 500 });
  }

  const count = await countCancelacionesProveedorEnVentana(admin, user.id);
  const hasta = profile?.suspension_cancelaciones_hasta || null;

  return NextResponse.json({
    count,
    suspension_cancelaciones_hasta: hasta,
    suspendido: isSuspendidoPorCancelaciones(profile),
  });
}
