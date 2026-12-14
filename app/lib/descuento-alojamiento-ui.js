/**
 * Helpers de UI/cliente para el descuento 5 € alojamiento.
 * (Sin server-only: usable desde páginas client y tests.)
 */

/**
 * URL del endpoint de descuento, o null si aún no hay sesión (userId).
 * No depende de perfilCliente.id (el select del perfil a menudo no incluye id).
 *
 * @param {string|null|undefined} userId
 * @param {string|null|undefined} vertical
 * @returns {string|null}
 */
export function resolveDescuentoAlojamientoApiUrl(userId, vertical) {
  if (!userId) return null;
  if (vertical === "alojamiento") {
    return "/api/descuento-alojamiento?ensure_bienvenida=1&vertical=alojamiento";
  }
  return "/api/descuento-alojamiento";
}
