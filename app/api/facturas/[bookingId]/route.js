import { createClient as createServiceClient } from "@supabase/supabase-js";
import { getAdminUser } from "@/lib/auth/requireAdmin";
import { createClient } from "@/lib/supabase/server";
import { resolverEmailUsuario } from "@/app/lib/email-usuario";
import { buildJustificanteHtml } from "@/app/lib/justificante-html";

const FORBIDDEN = { error: "No autorizado" };

function getServiceRoleClient() {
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
 * Justificante HTML de una reserva (no es factura fiscal).
 * Auth: sesión obligatoria.
 * Autorización: solo el CLIENTE de la reserva o un ADMIN verificado.
 * Idioma: ?lang=es|en (por defecto es).
 */
export async function GET(request, { params }) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return Response.json({ error: "No autenticado" }, { status: 401 });
  }

  const { bookingId } = await params;
  if (!bookingId || typeof bookingId !== "string") {
    return Response.json(FORBIDDEN, { status: 403 });
  }

  const adminUser = await getAdminUser();
  const isAdmin = Boolean(adminUser);

  const supabaseAdmin = getServiceRoleClient();
  if (!supabaseAdmin) {
    return Response.json({ error: "Configuración incompleta" }, { status: 500 });
  }

  const { data: authzRow } = await supabaseAdmin
    .from("bookings")
    .select("id, cliente_id")
    .eq("id", bookingId)
    .maybeSingle();

  const isCliente = authzRow?.cliente_id === user.id;
  if (!authzRow || (!isCliente && !isAdmin)) {
    return Response.json(FORBIDDEN, { status: 403 });
  }

  const { data: booking } = await supabaseAdmin
    .from("bookings")
    .select(
      `
      *,
      profiles!cliente_id (nombre, apellido, email_contacto, ciudad),
      services:service_id (
        titulo,
        vertical,
        precio,
        cancellation_policy,
        tipo_proveedor,
        profiles!proveedor_id (nombre, apellido, tipo_proveedor)
      )
    `,
    )
    .eq("id", bookingId)
    .single();

  if (!booking) {
    return Response.json(FORBIDDEN, { status: 403 });
  }

  const clienteEmail =
    (await resolverEmailUsuario(booking.cliente_id)) ||
    booking.profiles?.email_contacto ||
    "";

  let lang = "es";
  try {
    const url = new URL(request.url);
    if (url.searchParams.get("lang") === "en") lang = "en";
  } catch {
    // default es
  }

  const numeroJustificante = `HH-${bookingId.slice(0, 8).toUpperCase()}`;
  const html = buildJustificanteHtml({
    booking,
    bookingId,
    clienteEmail,
    lang,
  });

  return new Response(html, {
    headers: {
      "Content-Type": "text/html",
      "Content-Disposition": `attachment; filename="justificante-${numeroJustificante}.html"`,
    },
  });
}
