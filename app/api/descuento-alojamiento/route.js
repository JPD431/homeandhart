import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import {
  DESCUENTO_ALOJAMIENTO_EUR,
  DESCUENTO_ALOJAMIENTO_MIN_EUR,
  countDescuentosAlojamientoDisponibles,
  ensureBienvenidaDescuentoAlojamiento,
  loadDescuentoAlojamientoDisponible,
} from "@/app/lib/descuento-alojamiento";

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
 * GET /api/descuento-alojamiento
 * Estado del descuento 5 € para el cliente autenticado.
 * Query: ?ensure_bienvenida=1&vertical=alojamiento — intenta conceder bienvenida.
 */
export async function GET(request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const admin = getAdmin();
  if (!admin) {
    return NextResponse.json({ error: "Config incompleta" }, { status: 500 });
  }

  const ensure =
    request.nextUrl.searchParams.get("ensure_bienvenida") === "1" ||
    request.nextUrl.searchParams.get("ensure_bienvenida") === "true";
  const vertical = request.nextUrl.searchParams.get("vertical");

  if (ensure && vertical === "alojamiento") {
    await ensureBienvenidaDescuentoAlojamiento(admin, user.id);
  }

  const cupo = await loadDescuentoAlojamientoDisponible(admin, user.id);
  const count = await countDescuentosAlojamientoDisponibles(admin, user.id);

  return NextResponse.json({
    disponible: Boolean(cupo),
    count,
    importe: DESCUENTO_ALOJAMIENTO_EUR,
    minimo_reserva: DESCUENTO_ALOJAMIENTO_MIN_EUR,
    caduca_at: cupo?.caduca_at || null,
    origen: cupo?.origen || null,
  });
}
