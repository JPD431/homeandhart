import { normalizeProviderType } from "@/app/lib/provider-declarations";

export const NOMBRE_COMERCIAL_MAX_LEN = 120;

/**
 * Normaliza nombre comercial opcional (máx. 120). Vacío → null.
 * @param {unknown} value
 * @returns {{ ok: true, nombre_comercial: string | null } | { ok: false, error: string }}
 */
export function normalizeNombreComercial(value) {
  if (value == null) return { ok: true, nombre_comercial: null };
  if (typeof value !== "string") {
    return { ok: false, error: "Nombre comercial no válido." };
  }
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, nombre_comercial: null };
  if (trimmed.length > NOMBRE_COMERCIAL_MAX_LEN) {
    return {
      ok: false,
      error: `El nombre comercial no puede superar ${NOMBRE_COMERCIAL_MAX_LEN} caracteres.`,
    };
  }
  return { ok: true, nombre_comercial: trimmed };
}

/**
 * Nombre completo personal: "Nombre Apellido".
 * @param {{ nombre?: string | null, apellido?: string | null } | null | undefined} profile
 */
export function formatProviderPersonName(profile) {
  return [profile?.nombre?.trim(), profile?.apellido?.trim()]
    .filter(Boolean)
    .join(" ");
}

/**
 * Nombre público: "Nombre comercial (Nombre Apellido)" o solo el personal.
 * @param {{
 *   nombre?: string | null,
 *   apellido?: string | null,
 *   nombre_comercial?: string | null,
 * } | null | undefined} profile
 */
export function formatProviderPublicName(profile) {
  const person = formatProviderPersonName(profile);
  const commercial =
    typeof profile?.nombre_comercial === "string"
      ? profile.nombre_comercial.trim()
      : "";
  if (commercial && person) return `${commercial} (${person})`;
  if (commercial) return commercial;
  return person;
}

/**
 * Nombre corto para tarjetas: comercial + inicial, o nombre corto personal.
 * @param {{
 *   nombre?: string | null,
 *   apellido?: string | null,
 *   nombre_comercial?: string | null,
 * } | null | undefined} profile
 * @param {(nombre?: string|null, apellido?: string|null) => string} formatShortName
 */
export function formatProviderCardName(profile, formatShortName) {
  const commercial =
    typeof profile?.nombre_comercial === "string"
      ? profile.nombre_comercial.trim()
      : "";
  const short = formatShortName?.(profile?.nombre, profile?.apellido) || "";
  if (commercial && short) return `${commercial} (${short})`;
  if (commercial) return commercial;
  return short;
}

/**
 * Etiqueta Particular/Profesional o null si no hay tipo.
 * @param {unknown} tipo
 * @param {{ particular: string, profesional: string }} labels
 * @returns {string | null}
 */
export function providerTipoLabel(tipo, labels) {
  const normalized = normalizeProviderType(tipo);
  if (!normalized) return null;
  if (normalized === "particular") return labels.particular;
  return labels.profesional;
}
