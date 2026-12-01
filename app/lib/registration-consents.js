import {
  LEGAL_DOCS_VERSION,
  PRIVACY_VERSION,
  TERMS_VERSION,
} from "@/app/lib/legal-versions";
import { isValidSpanishNifCif, normalizeNifCif } from "@/app/lib/nif-cif";

/** Tipos de documento para user_consents (registro). */
export const REGISTRATION_CONSENT_TYPES = {
  mayorEdad: "mayor_edad",
  terminos: "terminos",
  cancelaciones: "cancelaciones",
  privacidad: "privacidad",
  intermediacion: "intermediacion",
  marketingEmail: "marketing_email",
  autorizacionPublicidad: "autorizacion_publicidad",
  veracidadNormativa: "veracidad_normativa",
  stripeConnect: "stripe_connect",
  responsabilidadFiscal: "responsabilidad_fiscal",
};

export const PROVIDER_TYPES = {
  particular: "particular",
  profesional: "profesional",
};

export const REQUIRED_REGISTRATION_CONSENT_KEYS = [
  "mayor_edad",
  "terminos_cancelaciones",
  "privacidad",
  "intermediacion",
];

export const REQUIRED_PROVIDER_CONSENT_KEYS = [
  "veracidad_normativa",
  "stripe_connect",
  "responsabilidad_fiscal",
];

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isTruthyConsent(value) {
  return value === true || value === "true" || value === 1 || value === "1";
}

/**
 * Valida las 4 casillas obligatorias del registro.
 * @param {Record<string, unknown>} consents
 * @returns {{ ok: true } | { ok: false, error: string, missing: string[] }}
 */
export function validateRequiredRegistrationConsents(consents = {}) {
  const missing = [];
  if (!isTruthyConsent(consents.mayor_edad)) missing.push("mayor_edad");
  if (!isTruthyConsent(consents.terminos_cancelaciones)) {
    missing.push("terminos_cancelaciones");
  }
  if (!isTruthyConsent(consents.privacidad)) missing.push("privacidad");
  if (!isTruthyConsent(consents.intermediacion)) missing.push("intermediacion");

  if (missing.length > 0) {
    return {
      ok: false,
      missing,
      error:
        "Debes marcar las casillas obligatorias de edad, condiciones, privacidad e intermediación.",
    };
  }
  return { ok: true };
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
 * Valida campos y casillas extras del registro como proveedor.
 * @param {{
 *   role?: string,
 *   tipo_proveedor?: unknown,
 *   nif_cif?: unknown,
 *   veracidad_normativa?: unknown,
 *   stripe_connect?: unknown,
 *   responsabilidad_fiscal?: unknown,
 * }} payload
 * @returns {{ ok: true, tipo_proveedor: string | null, nif_cif: string | null } | { ok: false, error: string, missing: string[] }}
 */
export function validateProviderRegistration(payload = {}) {
  if (payload.role !== "proveedor") {
    return { ok: true, tipo_proveedor: null, nif_cif: null };
  }

  const missing = [];
  const tipo = normalizeProviderType(payload.tipo_proveedor);
  if (!tipo) missing.push("tipo_proveedor");

  for (const key of REQUIRED_PROVIDER_CONSENT_KEYS) {
    if (!isTruthyConsent(payload[key])) missing.push(key);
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

  if (missing.length > 0) {
    return {
      ok: false,
      missing,
      error:
        "Como proveedor debes indicar el tipo (y NIF/CIF si eres profesional) y marcar las casillas obligatorias de proveedor.",
    };
  }

  return {
    ok: true,
    tipo_proveedor: tipo,
    nif_cif: tipo === PROVIDER_TYPES.profesional ? nif : null,
  };
}

/**
 * Normaliza flags de registro (obligatorias + opcionales + proveedor).
 * @param {Record<string, unknown>} consents
 */
export function normalizeRegistrationConsents(consents = {}) {
  return {
    mayor_edad: isTruthyConsent(consents.mayor_edad),
    terminos_cancelaciones: isTruthyConsent(consents.terminos_cancelaciones),
    privacidad: isTruthyConsent(consents.privacidad),
    intermediacion: isTruthyConsent(consents.intermediacion),
    marketing_email: isTruthyConsent(consents.marketing_email),
    autorizacion_publicidad: isTruthyConsent(consents.autorizacion_publicidad),
    veracidad_normativa: isTruthyConsent(consents.veracidad_normativa),
    stripe_connect: isTruthyConsent(consents.stripe_connect),
    responsabilidad_fiscal: isTruthyConsent(consents.responsabilidad_fiscal),
  };
}

/**
 * Metadata para signUp / handle_new_user (IP solo la pone el servidor).
 * @param {Record<string, unknown>} consents
 * @param {string | null | undefined} consentIp
 * @param {{
 *   role?: string,
 *   tipo_proveedor?: string | null,
 *   nif_cif?: string | null,
 * }} [provider]
 */
export function buildSignupConsentMetadata(consents, consentIp, provider = {}) {
  const n = normalizeRegistrationConsents(consents);
  const isProvider = provider.role === "proveedor";
  const tipo = isProvider ? normalizeProviderType(provider.tipo_proveedor) : null;
  const nif =
    isProvider && tipo === PROVIDER_TYPES.profesional
      ? normalizeNifCif(provider.nif_cif)
      : null;

  return {
    acepto_mayor_edad: n.mayor_edad,
    acepto_terminos: n.terminos_cancelaciones,
    acepto_cancelaciones: n.terminos_cancelaciones,
    acepto_privacidad: n.privacidad,
    acepto_intermediacion: n.intermediacion,
    acepto_marketing_email: n.marketing_email,
    acepto_autorizacion_publicidad: n.autorizacion_publicidad,
    acepto_veracidad_normativa: isProvider ? n.veracidad_normativa : false,
    acepto_stripe_connect: isProvider ? n.stripe_connect : false,
    acepto_responsabilidad_fiscal: isProvider ? n.responsabilidad_fiscal : false,
    tipo_proveedor: tipo,
    nif_cif: nif || null,
    terminos_version: TERMS_VERSION,
    cancelaciones_version: LEGAL_DOCS_VERSION,
    privacidad_version: PRIVACY_VERSION,
    legal_docs_version: LEGAL_DOCS_VERSION,
    // Solo el servidor debe pasar consent_ip (cabecera x-forwarded-for).
    consent_ip:
      typeof consentIp === "string" && consentIp.trim()
        ? consentIp.trim().slice(0, 128)
        : null,
  };
}

/**
 * Filas para user_consents a partir de flags de registro.
 * @param {string} userId
 * @param {ReturnType<typeof normalizeRegistrationConsents>} consents
 * @param {{ source?: string, ipAddress?: string | null, acceptedAt?: string, role?: string }} [opts]
 */
export function buildRegistrationConsentRows(userId, consents, opts = {}) {
  const source = opts.source || "registro";
  const acceptedAt = opts.acceptedAt || new Date().toISOString();
  const ip =
    typeof opts.ipAddress === "string" && opts.ipAddress.trim()
      ? opts.ipAddress.trim().slice(0, 128)
      : null;
  const n = normalizeRegistrationConsents(consents);
  const version = LEGAL_DOCS_VERSION;
  const includeProvider = opts.role === "proveedor";

  /** @type {Array<Record<string, unknown>>} */
  const rows = [];

  function push(documentType, accepted) {
    if (!accepted) return;
    rows.push({
      user_id: userId,
      document_type: documentType,
      document_version: version,
      accepted_at: acceptedAt,
      source,
      ip_address: ip,
    });
  }

  push(REGISTRATION_CONSENT_TYPES.mayorEdad, n.mayor_edad);
  push(REGISTRATION_CONSENT_TYPES.terminos, n.terminos_cancelaciones);
  push(REGISTRATION_CONSENT_TYPES.cancelaciones, n.terminos_cancelaciones);
  push(REGISTRATION_CONSENT_TYPES.privacidad, n.privacidad);
  push(REGISTRATION_CONSENT_TYPES.intermediacion, n.intermediacion);
  push(REGISTRATION_CONSENT_TYPES.marketingEmail, n.marketing_email);
  push(
    REGISTRATION_CONSENT_TYPES.autorizacionPublicidad,
    n.autorizacion_publicidad,
  );

  if (includeProvider) {
    push(REGISTRATION_CONSENT_TYPES.veracidadNormativa, n.veracidad_normativa);
    push(REGISTRATION_CONSENT_TYPES.stripeConnect, n.stripe_connect);
    push(
      REGISTRATION_CONSENT_TYPES.responsabilidadFiscal,
      n.responsabilidad_fiscal,
    );
  }

  return rows;
}
