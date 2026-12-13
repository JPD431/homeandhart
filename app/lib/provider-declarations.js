import { LEGAL_DOCS_VERSION } from "@/app/lib/legal-versions";
import { isValidSpanishNifCif, normalizeNifCif } from "@/app/lib/nif-cif";
import { normalizeNombreComercial } from "@/app/lib/provider-display";
import { isTruthyConsent } from "@/app/lib/registration-consents";

export const PROVIDER_TYPES = {
  particular: "particular",
  profesional: "profesional",
};

export const PROVIDER_DECLARATION_TYPES = {
  veracidadNormativa: "veracidad_normativa",
  stripeConnect: "stripe_connect",
  responsabilidadFiscal: "responsabilidad_fiscal",
};

export const REQUIRED_PROVIDER_DECLARATION_KEYS = [
  "veracidad_normativa",
  "stripe_connect",
  "responsabilidad_fiscal",
];

/**
 * ¿Falta completar el paso de declaraciones antes de publicar?
 * @param {{ tipo_proveedor?: string | null, nif_cif?: string | null } | null | undefined} perfil
 */
export function profileNeedsProviderDeclarations(perfil) {
  const tipo = normalizeProviderType(perfil?.tipo_proveedor);
  if (!tipo) return true;
  if (tipo === PROVIDER_TYPES.profesional && !normalizeNifCif(perfil?.nif_cif)) {
    return true;
  }
  return false;
}

/**
 * @param {unknown} value
 * @returns {"particular" | "profesional" | null}
 */
export function normalizeProviderType(value) {
  if (value === PROVIDER_TYPES.particular || value === PROVIDER_TYPES.profesional) {
    return value;
  }
  return null;
}

/**
 * @param {Record<string, unknown>} payload
 * @returns {{
 *   ok: true,
 *   tipo_proveedor: "particular" | "profesional",
 *   nif_cif: string | null,
 *   nombre_comercial: string | null,
 *   consents: { veracidad_normativa: boolean, stripe_connect: boolean, responsabilidad_fiscal: boolean },
 * } | { ok: false, error: string, missing: string[] }}
 */
export function validateProviderDeclarations(payload = {}) {
  const missing = [];
  const tipo = normalizeProviderType(payload.tipo_proveedor);
  if (!tipo) missing.push("tipo_proveedor");

  const consents = {
    veracidad_normativa: isTruthyConsent(payload.veracidad_normativa),
    stripe_connect: isTruthyConsent(payload.stripe_connect),
    responsabilidad_fiscal: isTruthyConsent(payload.responsabilidad_fiscal),
  };

  for (const key of REQUIRED_PROVIDER_DECLARATION_KEYS) {
    if (!consents[key]) missing.push(key);
  }

  const nif = normalizeNifCif(payload.nif_cif);
  if (tipo === PROVIDER_TYPES.profesional) {
    if (!nif) {
      missing.push("nif_cif");
    } else if (!isValidSpanishNifCif(nif)) {
      return {
        ok: false,
        missing: ["nif_cif"],
        error: "El NIF/CIF no tiene un formato válido.",
      };
    }
  }

  const nombreNorm = normalizeNombreComercial(payload.nombre_comercial);
  if (!nombreNorm.ok) {
    return {
      ok: false,
      missing: ["nombre_comercial"],
      error: nombreNorm.error,
    };
  }

  if (missing.length > 0) {
    return {
      ok: false,
      missing,
      error:
        "Debes indicar el tipo de proveedor (y NIF/CIF si eres profesional) y marcar las tres declaraciones obligatorias.",
    };
  }

  return {
    ok: true,
    tipo_proveedor: tipo,
    nif_cif: tipo === PROVIDER_TYPES.profesional ? nif : null,
    nombre_comercial:
      tipo === PROVIDER_TYPES.profesional ? nombreNorm.nombre_comercial : null,
    consents,
  };
}

/**
 * @param {string} userId
 * @param {ReturnType<typeof validateProviderDeclarations> & { ok: true }} validated
 * @param {{ ipAddress?: string | null, acceptedAt?: string, source?: string }} [opts]
 */
export function buildProviderDeclarationConsentRows(userId, validated, opts = {}) {
  const source = opts.source || "api";
  const acceptedAt = opts.acceptedAt || new Date().toISOString();
  const ip =
    typeof opts.ipAddress === "string" && opts.ipAddress.trim()
      ? opts.ipAddress.trim().slice(0, 128)
      : null;
  const version = LEGAL_DOCS_VERSION;

  return [
    PROVIDER_DECLARATION_TYPES.veracidadNormativa,
    PROVIDER_DECLARATION_TYPES.stripeConnect,
    PROVIDER_DECLARATION_TYPES.responsabilidadFiscal,
  ].map((document_type) => ({
    user_id: userId,
    document_type,
    document_version: version,
    accepted_at: acceptedAt,
    source,
    ip_address: ip,
  }));
}
