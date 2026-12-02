/**
 * GET ?bookingId=uuid
 * Devuelve la penalización guardada de cancelación por proveedor.
 * Solo el proveedor de la reserva.
 */

import { NextResponse } from "next/server";
import { createClient as createSupabaseJsClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

function getAdmin() {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    return null;
  }
  return createSupabaseJsClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

export async function GET(request) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const bookingId = (request.nextUrl.searchParams.get("bookingId") || "").trim();
  if (!bookingId) {
    return NextResponse.json({ error: "Falta bookingId" }, { status: 400 });
  }

  const admin = getAdmin();
  if (!admin) {
    return NextResponse.json(
      { error: "Configuración incompleta" },
      { status: 500 },
    );
  }

  const { data: booking, error: bookingError } = await admin
    .from("bookings")
    .select("id, estado, services:service_id (proveedor_id)")
    .eq("id", bookingId)
    .maybeSingle();

  if (bookingError) {
    return NextResponse.json({ error: bookingError.message }, { status: 500 });
  }
  if (!booking) {
    return NextResponse.json({ error: "Reserva no encontrada" }, { status: 404 });
  }

  const svc = Array.isArray(booking.services)
    ? booking.services[0]
    : booking.services;
  if (!svc?.proveedor_id || svc.proveedor_id !== user.id) {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  }

  if (booking.estado !== "cancelada_proveedor") {
    return NextResponse.json({
      indemnizacion_total: null,
      found: false,
      reason: "estado_no_cancelada_proveedor",
    });
  }

  const { data: row, error: penError } = await admin
    .from("proveedor_penalizaciones")
    .select("indemnizacion_total, base_indemnizacion, parte_plataforma")
    .eq("booking_id", bookingId)
    .maybeSingle();

  if (penError) {
    return NextResponse.json({ error: penError.message }, { status: 500 });
  }

  if (!row) {
    return NextResponse.json({
      indemnizacion_total: null,
      found: false,
    });
  }

  const indemnizacion =
    row.indemnizacion_total != null ? Number(row.indemnizacion_total) : null;

  return NextResponse.json({
    found: true,
    indemnizacion_total: Number.isFinite(indemnizacion) ? indemnizacion : null,
    base_indemnizacion:
      row.base_indemnizacion != null ? Number(row.base_indemnizacion) : null,
  });
}
