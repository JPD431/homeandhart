import { createClient as createServiceClient } from "@supabase/supabase-js";
import { getAdminUser } from "@/lib/auth/requireAdmin";
import { createClient } from "@/lib/supabase/server";
import { resolverEmailUsuario } from "@/app/lib/email-usuario";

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

function money(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "0.00";
  return n.toFixed(2);
}

/**
 * Formatea YYYY-MM-DD (o ISO con fecha al inicio) sin new Date() / timezone.
 * es → dd/mm/aaaa; en → mm/dd/yyyy; sin idioma → dd/mm/aaaa.
 * @param {unknown} value
 * @param {'es'|'en'|null|undefined} [lang]
 */
function formatJustificanteDate(value, lang = null) {
  if (value == null || value === "") return "";
  const raw = String(value).trim();
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return raw;
  const [, y, mo, d] = m;
  if (lang === "en") return `${mo}/${d}/${y}`;
  return `${d}/${mo}/${y}`;
}

/**
 * Justificante HTML de una reserva (no es factura fiscal).
 * Auth: sesión obligatoria.
 * Autorización: solo el CLIENTE de la reserva o un ADMIN verificado.
 */
export async function GET(_request, { params }) {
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
      services:service_id (titulo, vertical, precio, profiles!proveedor_id (nombre, apellido))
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

  const precioTotal = Number(booking.precio_total) || 0;
  const creditoAplicado = Number(booking.credito_aplicado) || 0;
  const descuentoAlojamiento =
    Number(booking.descuento_alojamiento_aplicado) || 0;
  const totalPagado = Math.max(
    0,
    precioTotal - creditoAplicado - descuentoAlojamiento,
  );
  // El HTML del justificante no tiene selector de idioma hoy → dd/mm/aaaa.
  const justificanteLang = null;
  const fecha = formatJustificanteDate(booking.created_at, justificanteLang);
  const fechaInicio = formatJustificanteDate(
    booking.fecha_inicio,
    justificanteLang,
  );
  const fechaFin = formatJustificanteDate(booking.fecha_fin, justificanteLang);
  const numeroJustificante = `HH-${bookingId.slice(0, 8).toUpperCase()}`;

  const conceptRows = [
    `<tr>
      <td>Precio del servicio</td>
      <td style="text-align:right;">${money(precioTotal)}€</td>
    </tr>`,
  ];
  if (descuentoAlojamiento > 0) {
    conceptRows.push(`<tr>
      <td>Descuento alojamiento</td>
      <td style="text-align:right;">−${money(descuentoAlojamiento)}€</td>
    </tr>`);
  }
  if (creditoAplicado > 0) {
    conceptRows.push(`<tr>
      <td>Crédito aplicado</td>
      <td style="text-align:right;">−${money(creditoAplicado)}€</td>
    </tr>`);
  }

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: Arial, sans-serif; padding: 40px; color: #111; }
        .header { display: flex; justify-content: space-between; margin-bottom: 40px; }
        .logo { font-size: 24px; font-weight: bold; color: #1d4f91; }
        .slogan { font-size: 12px; color: #666; font-style: italic; }
        h2 { color: #1d4f91; border-bottom: 2px solid #e8f0fb; padding-bottom: 8px; }
        .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin: 20px 0; }
        .info-box { background: #f7f5f2; padding: 16px; border-radius: 8px; }
        .info-box label { font-size: 11px; color: #888; text-transform: uppercase; }
        .info-box p { margin: 4px 0 0; font-size: 14px; }
        table { width: 100%; border-collapse: collapse; margin: 20px 0; }
        th { background: #1d4f91; color: white; padding: 10px; text-align: left; font-size: 13px; }
        td { padding: 10px; border-bottom: 1px solid #e8e4de; font-size: 13px; }
        .total-row { font-weight: bold; background: #e8f0fb; }
        .footer { margin-top: 40px; font-size: 11px; color: #888; text-align: center; }
        .disclaimer { margin-top: 16px; font-size: 12px; color: #555; }
      </style>
    </head>
    <body>
      <div class="header">
        <div>
          <div class="logo">Home&Heart</div>
          <div class="slogan">Donde estés, estamos.</div>
        </div>
        <div style="text-align: right; font-size: 13px; color: #444;">
          <strong>Justificante de reserva ${numeroJustificante}</strong><br>
          Fecha: ${fecha}<br>
          homeandheart.es
        </div>
      </div>

      <h2>Datos de la reserva</h2>
      <div class="info-grid">
        <div class="info-box">
          <label>Cliente</label>
          <p>${booking.profiles?.nombre || ""} ${booking.profiles?.apellido || ""}</p>
          <p style="color:#666; font-size:12px;">${clienteEmail}</p>
        </div>
        <div class="info-box">
          <label>Proveedor</label>
          <p>${booking.services?.profiles?.nombre || ""} ${booking.services?.profiles?.apellido || ""}</p>
        </div>
      </div>

      <div class="info-box" style="margin-bottom: 20px;">
        <label>Servicio</label>
        <p>${booking.services?.titulo || "Servicio Home&Heart"}</p>
        <p style="color:#666; font-size:12px;">
          ${fechaInicio}${fechaFin ? " → " + fechaFin : ""}
          ${booking.hora ? " · " + booking.hora : ""}
        </p>
        <p style="color:#666; font-size:12px;">Estado: ${booking.estado || "—"}</p>
      </div>

      <h2>Importes</h2>
      <table>
        <tr>
          <th>Concepto</th>
          <th style="text-align:right;">Importe</th>
        </tr>
        ${conceptRows.join("\n")}
        <tr class="total-row">
          <td>Total pagado</td>
          <td style="text-align:right;">${money(totalPagado)}€</td>
        </tr>
      </table>

      <div class="footer">
        Home&Heart · homeandheart.es · soporte@homeandheart.es<br>
        <p class="disclaimer">Este documento es un justificante de la reserva y no sustituye a una factura fiscal.</p>
      </div>
    </body>
    </html>
  `;

  return new Response(html, {
    headers: {
      "Content-Type": "text/html",
      "Content-Disposition": `attachment; filename="justificante-${numeroJustificante}.html"`,
    },
  });
}
