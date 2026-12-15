/**
 * Bloque de notificación de contenido ilegal (cláusula 13 Condiciones).
 * Se antepone a reports.descripcion sin migración de columnas.
 */

export const UBICACION_MAX_LEN = 500;

/**
 * Ignora cualquier nombre/correo que mande el cliente en el body.
 * @param {{
 *   nombreAuth: string | null | undefined,
 *   correoAuth: string | null | undefined,
 *   body?: Record<string, unknown> | null,
 * }} params
 */
export function resolveNotificanteFromAuth({
  nombreAuth,
  correoAuth,
  body: _body,
}) {
  void _body; // el cliente no es fuente de verdad
  const nombre =
    typeof nombreAuth === "string" && nombreAuth.trim()
      ? nombreAuth.trim()
      : "Usuario";
  const correo =
    typeof correoAuth === "string" && correoAuth.trim()
      ? correoAuth.trim()
      : "";
  return { nombre, correo };
}

/**
 * @param {unknown} value
 * @returns {{ ok: true, ubicacion: string } | { ok: false, status: number, error: string }}
 */
export function normalizeUbicacion(value) {
  if (typeof value !== "string") {
    return {
      ok: false,
      status: 400,
      error: "Indica dónde está el contenido (enlace o descripción).",
    };
  }
  const ubicacion = value.trim();
  if (!ubicacion) {
    return {
      ok: false,
      status: 400,
      error: "Indica dónde está el contenido (enlace o descripción).",
    };
  }
  if (ubicacion.length > UBICACION_MAX_LEN) {
    return {
      ok: false,
      status: 400,
      error: `La ubicación no puede superar ${UBICACION_MAX_LEN} caracteres.`,
    };
  }
  return { ok: true, ubicacion };
}

/**
 * @param {{
 *   notificanteNombre: string,
 *   notificanteCorreo: string,
 *   ubicacion: string,
 *   descripcionUsuario: string,
 * }} params
 */
export function buildReportDescripcion({
  notificanteNombre,
  notificanteCorreo,
  ubicacion,
  descripcionUsuario,
}) {
  const nombre = String(notificanteNombre || "Usuario").trim() || "Usuario";
  const correo = String(notificanteCorreo || "").trim();
  const correoPart = correo ? ` <${correo}>` : "";
  const cuerpo = String(descripcionUsuario || "").trim();
  return `Notifica: ${nombre}${correoPart}\nUbicación: ${String(ubicacion || "").trim()}\n\n${cuerpo}`;
}

/**
 * Valida ubicación + descripción libre y compone el texto a guardar.
 * Nombre/correo siempre vienen de auth (no del body).
 * @param {{
 *   body: Record<string, unknown>,
 *   nombreAuth: string | null | undefined,
 *   correoAuth: string | null | undefined,
 * }} params
 * @returns {{
 *   ok: true,
 *   descripcion: string,
 *   ubicacion: string,
 *   notificante: { nombre: string, correo: string },
 *   descripcionUsuario: string,
 * } | {
 *   ok: false,
 *   status: number,
 *   error: string,
 * }}
 */
export function prepareReportDescripcion({ body, nombreAuth, correoAuth }) {
  const descripcionUsuario =
    typeof body?.descripcion === "string" ? body.descripcion.trim() : "";
  if (!descripcionUsuario) {
    return {
      ok: false,
      status: 400,
      error: "Describe el problema antes de enviar.",
    };
  }

  const ubicacionNorm = normalizeUbicacion(body?.ubicacion);
  if (!ubicacionNorm.ok) {
    return ubicacionNorm;
  }

  const notificante = resolveNotificanteFromAuth({
    nombreAuth,
    correoAuth,
    body,
  });

  return {
    ok: true,
    ubicacion: ubicacionNorm.ubicacion,
    notificante,
    descripcionUsuario,
    descripcion: buildReportDescripcion({
      notificanteNombre: notificante.nombre,
      notificanteCorreo: notificante.correo,
      ubicacion: ubicacionNorm.ubicacion,
      descripcionUsuario,
    }),
  };
}
