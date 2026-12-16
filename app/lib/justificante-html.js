import {
  buildPagoDesgloseFromBooking,
  cancelPolicyJustificanteCopy,
  formatJustificanteDate,
  pagoDesgloseLabels,
} from "@/app/lib/pago-desglose";

function money(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "0.00";
  return n.toFixed(2);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * @param {{
 *   booking: object,
 *   bookingId: string,
 *   clienteEmail?: string,
 *   lang?: 'es'|'en',
 * }} opts
 */
export function buildJustificanteHtml(opts) {
  const booking = opts.booking;
  const bookingId = opts.bookingId;
  const lang = opts.lang === "en" ? "en" : "es";
  const L = pagoDesgloseLabels(lang);
  const desglose = buildPagoDesgloseFromBooking(booking);

  const fecha = formatJustificanteDate(booking.created_at, lang);
  const fechaInicio = formatJustificanteDate(booking.fecha_inicio, lang);
  const fechaFin = formatJustificanteDate(booking.fecha_fin, lang);
  const numeroJustificante = `HH-${String(bookingId).slice(0, 8).toUpperCase()}`;

  const tipoRaw =
    booking.services?.tipo_proveedor ||
    booking.services?.profiles?.tipo_proveedor ||
    null;
  const tipoLabel =
    tipoRaw === "profesional"
      ? L.profesional
      : tipoRaw === "particular"
        ? L.particular
        : null;

  const horas =
    booking.duracion_horas != null && Number(booking.duracion_horas) > 0
      ? Number(booking.duracion_horas)
      : null;

  const policy =
    booking.services?.cancellation_policy ||
    booking.cancellation_policy ||
    null;
  const cancelCopy = cancelPolicyJustificanteCopy(policy, lang);

  const labelFor = (key) => {
    if (key === "servicio") return L.servicio;
    if (key === "comision") return L.comision;
    if (key === "descuento") return L.descuento;
    if (key === "credito") return L.credito;
    return key;
  };

  const conceptRows = desglose.lines.map((line) => {
    const amount = line.amount;
    const display =
      amount < 0 ? `−${money(Math.abs(amount))}€` : `${money(amount)}€`;
    return `<tr>
      <td>${escapeHtml(labelFor(line.key))}</td>
      <td style="text-align:right;">${display}</td>
    </tr>`;
  });

  const metaExtras = [];
  metaExtras.push(
    `<p style="color:#666; font-size:12px;">${escapeHtml(L.numeroReserva)}: ${escapeHtml(numeroJustificante)}</p>`,
  );
  if (tipoLabel) {
    metaExtras.push(
      `<p style="color:#666; font-size:12px;">${escapeHtml(L.tipoProveedor)}: ${escapeHtml(tipoLabel)}</p>`,
    );
  }
  if (horas != null) {
    metaExtras.push(
      `<p style="color:#666; font-size:12px;">${escapeHtml(L.horas)}: ${horas}</p>`,
    );
  }

  const cancelBlock = cancelCopy
    ? `<div class="info-box" style="margin-bottom: 20px;">
        <label>${escapeHtml(L.modalidadCancelacion)}</label>
        <p>${escapeHtml(cancelCopy.title)}</p>
        <p style="color:#666; font-size:12px;">${escapeHtml(cancelCopy.desc)}</p>
      </div>`
    : "";

  return `<!DOCTYPE html>
    <html lang="${lang}">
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
        .iva-note { margin-top: 8px; font-size: 12px; color: #666; }
      </style>
    </head>
    <body>
      <div class="header">
        <div>
          <div class="logo">Home&Heart</div>
          <div class="slogan">Donde estés, estamos.</div>
        </div>
        <div style="text-align: right; font-size: 13px; color: #444;">
          <strong>${escapeHtml(L.justificanteTitulo)} ${escapeHtml(numeroJustificante)}</strong><br>
          ${escapeHtml(L.fecha)}: ${escapeHtml(fecha)}<br>
          homeandheart.es
        </div>
      </div>

      <h2>${escapeHtml(lang === "en" ? "Booking details" : "Datos de la reserva")}</h2>
      <div class="info-grid">
        <div class="info-box">
          <label>${escapeHtml(L.cliente)}</label>
          <p>${escapeHtml(booking.profiles?.nombre || "")} ${escapeHtml(booking.profiles?.apellido || "")}</p>
          <p style="color:#666; font-size:12px;">${escapeHtml(opts.clienteEmail || "")}</p>
        </div>
        <div class="info-box">
          <label>${escapeHtml(L.proveedor)}</label>
          <p>${escapeHtml(booking.services?.profiles?.nombre || "")} ${escapeHtml(booking.services?.profiles?.apellido || "")}</p>
        </div>
      </div>

      <div class="info-box" style="margin-bottom: 20px;">
        <label>${escapeHtml(L.servicioTitulo)}</label>
        <p>${escapeHtml(booking.services?.titulo || "Servicio Home&Heart")}</p>
        <p style="color:#666; font-size:12px;">
          ${escapeHtml(fechaInicio)}${fechaFin ? " → " + escapeHtml(fechaFin) : ""}
          ${booking.hora ? " · " + escapeHtml(booking.hora) : ""}
        </p>
        <p style="color:#666; font-size:12px;">${escapeHtml(L.estado)}: ${escapeHtml(booking.estado || "—")}</p>
        ${metaExtras.join("\n")}
      </div>

      ${cancelBlock}

      <h2>${escapeHtml(lang === "en" ? "Amounts" : "Importes")}</h2>
      <table>
        <tr>
          <th>${escapeHtml(L.concepto)}</th>
          <th style="text-align:right;">${escapeHtml(L.importe)}</th>
        </tr>
        ${conceptRows.join("\n")}
        <tr class="total-row">
          <td>${escapeHtml(L.totalPagadoLabel)}</td>
          <td style="text-align:right;">${money(desglose.totalAPagar)}€</td>
        </tr>
      </table>
      <p class="iva-note">${escapeHtml(L.ivaNota)}</p>

      <div class="footer">
        Home&Heart · homeandheart.es · info@homeandheart.es<br>
        <p class="disclaimer">${escapeHtml(L.disclaimer)}</p>
      </div>
    </body>
    </html>`;
}
