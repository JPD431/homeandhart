import { LEGAL_DOCS_VERSION } from "@/app/lib/legal-versions";
import { addMonthsUtc } from "@/app/lib/conservacion";

/**
 * Versión del aviso de cookies (banner + política de trabajo).
 * Al cambiar el texto sustancial del aviso, sube esta versión para
 * volver a mostrar el banner a quien ya lo había aceptado.
 */
export const COOKIE_NOTICE_VERSION = LEGAL_DOCS_VERSION;

export const COOKIE_NOTICE_STORAGE_KEY = "cookie_consent";

/** Identificador aleatorio del navegador para el log en servidor. */
export const COOKIE_VISITOR_ID_KEY = "cookie_visitor_id";

/** Caducidad máxima de la elección (meses). */
export const COOKIE_CONSENT_MAX_MONTHS = 24;

/** Evento para reabrir el panel de preferencias desde el Footer. */
export const COOKIE_PREFERENCES_EVENT = "hh:open-cookie-preferences";

/** Evento cuando cambia el consentimiento guardado. */
export const COOKIE_CONSENT_CHANGED_EVENT = "hh:cookie-consent-changed";

/**
 * @typedef {{
 *   version: string,
 *   analytics: boolean,
 *   advertising: boolean,
 *   decided_at: string,
 *   server_synced?: boolean,
 * }} CookieConsent
 */

/**
 * ¿La decisión tiene más de COOKIE_CONSENT_MAX_MONTHS?
 * En el límite exacto sigue siendo válida; justo después, no.
 *
 * @param {string} decidedAt
 * @param {Date} [now]
 */
export function isCookieConsentExpired(decidedAt, now = new Date()) {
  const decided = new Date(decidedAt);
  if (!Number.isFinite(decided.getTime())) return true;
  const expiresAt = addMonthsUtc(decided, COOKIE_CONSENT_MAX_MONTHS);
  return now.getTime() > expiresAt.getTime();
}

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
    /** @type {CookieConsent} */
    const consent = {
      version: parsed.version,
      analytics: parsed.analytics,
      advertising: parsed.advertising,
      decided_at: parsed.decided_at,
    };
    if (typeof parsed.server_synced === "boolean") {
      consent.server_synced = parsed.server_synced;
    }
    return consent;
  } catch {
    return null;
  }
}

/** True si hay decisión válida para la versión actual y no caducada (>24 meses). */
export function hasValidConsentDecision(
  consent = readCookieConsent(),
  version = COOKIE_NOTICE_VERSION,
  now = new Date(),
) {
  return Boolean(
    consent &&
      consent.version === version &&
      typeof consent.analytics === "boolean" &&
      typeof consent.advertising === "boolean" &&
      !isCookieConsentExpired(consent.decided_at, now),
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
    server_synced: false,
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

/**
 * Actualiza solo la marca server_synced en localStorage.
 * @param {boolean} synced
 * @returns {CookieConsent | null}
 */
export function markCookieConsentServerSynced(synced = true) {
  const current = readCookieConsent();
  if (!current) return null;
  const next = { ...current, server_synced: Boolean(synced) };
  try {
    localStorage.setItem(COOKIE_NOTICE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  return next;
}

/**
 * Genera o reutiliza el visitor_id del navegador.
 * @returns {string | null}
 */
export function getOrCreateVisitorId() {
  if (typeof window === "undefined") return null;
  try {
    const existing = localStorage.getItem(COOKIE_VISITOR_ID_KEY);
    if (
      existing &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        existing,
      )
    ) {
      return existing;
    }
    const id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : null;
    if (!id) return null;
    localStorage.setItem(COOKIE_VISITOR_ID_KEY, id);
    return id;
  } catch {
    return null;
  }
}

/**
 * Envía la decisión al servidor. No lanza a la UI: devuelve ok/false.
 * - 2xx → server_synced=true
 * - 400 → server_synced=true (no reintentar payload inválido en cada carga)
 * - red / 5xx → server_synced=false (reintentar más tarde)
 *
 * @param {CookieConsent} consent
 * @returns {Promise<boolean>}
 */
export async function syncCookieConsentToServer(consent) {
  if (!consent || typeof window === "undefined") return false;
  const visitorId = getOrCreateVisitorId();
  if (!visitorId) return false;

  try {
    const res = await fetch("/api/cookie-consent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        visitor_id: visitorId,
        version: consent.version,
        analitica: consent.analytics,
        publicidad: consent.advertising,
        decided_at: consent.decided_at,
      }),
    });
    if (res.ok) {
      markCookieConsentServerSynced(true);
      return true;
    }
    if (res.status === 400) {
      markCookieConsentServerSynced(true);
      return false;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Si hay decisión local válida sin confirmar en servidor, reintenta una vez.
 * @returns {Promise<boolean>}
 */
export async function retryPendingCookieConsentSync() {
  const consent = readCookieConsent();
  if (!hasValidConsentDecision(consent)) return false;
  if (consent.server_synced === true) return false;
  return syncCookieConsentToServer(consent);
}

export function openCookiePreferences() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(COOKIE_PREFERENCES_EVENT));
}
