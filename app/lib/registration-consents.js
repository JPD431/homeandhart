import {
  LEGAL_DOCS_VERSION,
  PRIVACY_VERSION,
  TERMS_VERSION,
} from "@/app/lib/legal-versions";

/** Tipos de documento para user_consents (registro). */
export const REGISTRATION_CONSENT_TYPES = {
  mayorEdad: "mayor_edad",
  terminos: "terminos",
  cancelaciones: "cancelaciones",
  privacidad: "privacidad",
  intermediacion: "intermediacion",
  marketingEmail: "marketing_email",
  autorizacionPublicidad: "autorizacion_publicidad",
};

/**
 * Claves internas que deben quedar a true (la UI las agrupa en 2 casillas).
 * Casilla (a) → mayor_edad + terminos_cancelaciones + intermediacion.
 * Casilla (b) → privacidad.
 */
export const REQUIRED_REGISTRATION_CONSENT_KEYS = [
  "mayor_edad",
  "terminos_cancelaciones",
  "privacidad",
  "intermediacion",
];

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isTruthyConsent(value) {
  return value === true || value === "true" || value === 1 || value === "1";
}

/**
 * Expande las 3 casillas de UI a los flags que espera el backend / trigger.
 * (a) condicionesUso → mayor_edad + terminos_cancelaciones + intermediacion
 * (b) privacidad
 * (c) marketingEmail (opcional)
 * autorizacionPublicidad solo en declaraciones de proveedor, no en registro.
 *
 * @param {{
 *   condicionesUso?: unknown,
 *   privacidad?: unknown,
 *   marketingEmail?: unknown,
 *   autorizacionPublicidad?: unknown,
 * }} ui
 */
export function buildConsentsFromUiCheckboxes(ui = {}) {
  const condiciones = isTruthyConsent(ui.condicionesUso);
  return normalizeRegistrationConsents({
    mayor_edad: condiciones,
    terminos_cancelaciones: condiciones,
    intermediacion: condiciones,
    privacidad: ui.privacidad,
    marketing_email: ui.marketingEmail,
    autorizacion_publicidad: ui.autorizacionPublicidad,
  });
}

/**
 * Valida los flags internos obligatorios (4) tras expandir la UI.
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
        "Debes marcar las casillas obligatorias de condiciones de uso y privacidad.",
    };
  }
  return { ok: true };
}

/**
 * Normaliza flags de registro (obligatorias + opcionales).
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
  };
}

/**
 * Metadata para signUp / handle_new_user (IP solo la pone el servidor).
 * @param {Record<string, unknown>} consents
 * @param {string | null | undefined} consentIp
 */
export function buildSignupConsentMetadata(consents, consentIp) {
  const n = normalizeRegistrationConsents(consents);
  return {
    acepto_mayor_edad: n.mayor_edad,
    acepto_terminos: n.terminos_cancelaciones,
    acepto_cancelaciones: n.terminos_cancelaciones,
    acepto_privacidad: n.privacidad,
    acepto_intermediacion: n.intermediacion,
    acepto_marketing_email: n.marketing_email,
    acepto_autorizacion_publicidad: n.autorizacion_publicidad,
    terminos_version: TERMS_VERSION,
    cancelaciones_version: LEGAL_DOCS_VERSION,
    privacidad_version: PRIVACY_VERSION,
    legal_docs_version: LEGAL_DOCS_VERSION,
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
 * @param {{ source?: string, ipAddress?: string | null, acceptedAt?: string }} [opts]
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

  return rows;
}
