import { LEGAL_DOCS_VERSION } from "@/app/lib/legal-versions";

/**
 * Versión del aviso de cookies (banner + política de trabajo).
 * Al cambiar el texto sustancial del aviso, sube esta versión para
 * volver a mostrar el banner a quien ya lo había aceptado.
 */
export const COOKIE_NOTICE_VERSION = LEGAL_DOCS_VERSION;

export const COOKIE_NOTICE_STORAGE_KEY = "cookie_consent";

/** Evento para reabrir el panel de preferencias desde el Footer. */
export const COOKIE_PREFERENCES_EVENT = "hh:open-cookie-preferences";

/** Evento cuando cambia el consentimiento guardado. */
export const COOKIE_CONSENT_CHANGED_EVENT = "hh:cookie-consent-changed";

/**
 * @typedef {{ version: string, analytics: boolean, advertising: boolean, decided_at: string }} CookieConsent
 */

/**
 * @returns {CookieConsent | null}
 */
export function readCookieConsent() {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(COOKIE_NOTICE_STORAGE_KEY);
    if (!raw) return null;
    if (!raw.startsWith("{")) return null;
    const parsed = JSON.parse(raw);
    if (
      typeof parsed?.analytics !== "boolean" ||
      typeof parsed?.advertising !== "boolean" ||
      typeof parsed?.version !== "string" ||
      typeof parsed?.decided_at !== "string"
    ) {
      return null;
    }
    return {
      version: parsed.version,
      analytics: parsed.analytics,
      advertising: parsed.advertising,
      decided_at: parsed.decided_at,
    };
  } catch {
    return null;
  }
}

/** True si hay decisión válida para la versión actual del aviso. */
export function hasValidConsentDecision(
  consent = readCookieConsent(),
  version = COOKIE_NOTICE_VERSION,
) {
  return Boolean(
    consent &&
      consent.version === version &&
      typeof consent.analytics === "boolean" &&
      typeof consent.advertising === "boolean",
  );
}

/**
 * @param {{ analytics: boolean, advertising: boolean }} choice
 * @returns {CookieConsent}
 */
export function buildConsentChoice(choice) {
  return {
    version: COOKIE_NOTICE_VERSION,
    analytics: Boolean(choice.analytics),
    advertising: Boolean(choice.advertising),
    decided_at: new Date().toISOString(),
  };
}

/**
 * @param {{ analytics: boolean, advertising: boolean }} choice
 * @returns {CookieConsent | null}
 */
export function saveCookieConsent(choice) {
  const next = buildConsentChoice(choice);
  try {
    localStorage.setItem(COOKIE_NOTICE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore quota / private mode */
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(COOKIE_CONSENT_CHANGED_EVENT, { detail: next }),
    );
  }
  return next;
}

export function openCookiePreferences() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(COOKIE_PREFERENCES_EVENT));
}
