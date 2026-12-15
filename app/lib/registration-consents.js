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
 * Flags internos obligatorios (una casilla de UI por cada uno).
 */
export const REQUIRED_REGISTRATION_CONSENT_KEYS = [
  "mayor_edad",
  "terminos_cancelaciones",
  "privacidad",
  "intermediacion",
];

const MISSING_MESSAGES_ES = Object.freeze({
  mayor_edad: "Debes declarar que eres mayor de 18 años.",
  terminos_cancelaciones:
    "Debes aceptar las Condiciones generales de uso y la Política de cancelaciones, reembolsos e incidencias.",
  privacidad: "Debes confirmar que has leído la Política de privacidad.",
  intermediacion:
    "Debes confirmar que entiendes que Home & Heart es una plataforma intermediaria.",
  several:
    "Debes marcar todas las casillas obligatorias (mayoría de edad, condiciones, privacidad e intermediación).",
});

const MISSING_MESSAGES_EN = Object.freeze({
  mayor_edad: "You must declare that you are 18 years of age or older.",
  terminos_cancelaciones:
    "You must accept the General Terms of Use and the Cancellation, refunds and incidents Policy.",
  privacidad: "You must confirm that you have read the Privacy Policy.",
  intermediacion:
    "You must confirm that you understand Home & Heart is an intermediary platform.",
  several:
    "You must tick all required boxes (age of majority, terms, privacy and intermediary role).",
});

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isTruthyConsent(value) {
  return value === true || value === "true" || value === 1 || value === "1";
}

/**
 * Mapea las 4 casillas de UI (+ opcionales) a los flags del backend.
 * mayorEdad → mayor_edad
 * condiciones → terminos_cancelaciones
 * privacidad → privacidad
 * intermediacion → intermediacion
 *
 * Compat: si llega `condicionesUso` (UI antigua), se aplica a mayor_edad +
 * terminos_cancelaciones + intermediacion (sin tocar privacidad).
 *
 * @param {{
 *   mayorEdad?: unknown,
 *   condiciones?: unknown,
 *   privacidad?: unknown,
 *   intermediacion?: unknown,
 *   marketingEmail?: unknown,
 *   autorizacionPublicidad?: unknown,
 *   condicionesUso?: unknown,
 * }} ui
 */
export function buildConsentsFromUiCheckboxes(ui = {}) {
  const usesSplitUi =
    "mayorEdad" in ui || "condiciones" in ui || "intermediacion" in ui;

  if (usesSplitUi || !("condicionesUso" in ui)) {
    return normalizeRegistrationConsents({
      mayor_edad: ui.mayorEdad,
      terminos_cancelaciones: ui.condiciones,
      intermediacion: ui.intermediacion,
      privacidad: ui.privacidad,
      marketing_email: ui.marketingEmail,
      autorizacion_publicidad: ui.autorizacionPublicidad,
    });
  }

  // Compat UI antigua (una sola casilla condicionesUso).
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
 * @param {string[]} missing
 * @param {'es'|'en'|string} [lang]
 */
export function messageForMissingRegistrationConsents(missing = [], lang = "es") {
  const pack = String(lang).toLowerCase().startsWith("en")
    ? MISSING_MESSAGES_EN
    : MISSING_MESSAGES_ES;
  if (!missing.length) return pack.several;
  if (missing.length === 1) {
    return pack[missing[0]] || pack.several;
  }
  return pack.several;
}

/**
 * Valida los flags internos obligatorios (4).
 * @param {Record<string, unknown>} consents
 * @param {{ lang?: string }} [opts]
 * @returns {{ ok: true } | { ok: false, error: string, missing: string[] }}
 */
export function validateRequiredRegistrationConsents(consents = {}, opts = {}) {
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
      error: messageForMissingRegistrationConsents(missing, opts.lang || "es"),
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
