import {
  hasValidConsentDecision,
  readCookieConsent,
} from "@/app/lib/cookie-notice";

const UUID_RE =
  /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/gi;

/** Rutas privadas: no enviar page_view ni eventos de navegación. */
export const ANALYTICS_EXCLUDED_PREFIXES = [
  "/familia",
  "/chat",
  "/dashboard",
  "/admin",
  "/editar-perfil",
  "/ser-proveedor",
  "/subir-dni",
  "/completar-perfil",
  "/pasaporte",
  "/reserva",
  "/resena",
  "/confirmar-servicio",
];

const VENDOR_COOKIE_PREFIXES = ["_ga", "_gid", "_gcl", "_gac", "_fbp", "_fbc"];

/**
 * Quita prefijo de idioma, query/hash y sustituye UUIDs por [id].
 * @param {string} pathnameOrUrl
 * @returns {string}
 */
export function sanitizeAnalyticsPath(pathnameOrUrl) {
  if (typeof pathnameOrUrl !== "string" || !pathnameOrUrl) return "/";

  let path = pathnameOrUrl;
  try {
    if (/^https?:\/\//i.test(path)) {
      path = new URL(path).pathname;
    }
  } catch {
    /* keep raw */
  }

  path = path.split("?")[0].split("#")[0] || "/";
  path = path.replace(/^\/(es|en)(?=\/|$)/, "") || "/";
  if (!path.startsWith("/")) path = `/${path}`;

  path = path.replace(UUID_RE, "[id]");
  // IDs cortos numéricos en segmentos (p. ej. /anuncio/123)
  path = path.replace(/\/\d{6,}(?=\/|$)/g, "/[id]");

  return path === "" ? "/" : path;
}

/**
 * @param {string} pathnameOrUrl
 * @returns {boolean}
 */
export function isAnalyticsPathExcluded(pathnameOrUrl) {
  const path = sanitizeAnalyticsPath(pathnameOrUrl);
  return ANALYTICS_EXCLUDED_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}

export function getDefaultGoogleConsent() {
  return {
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
    analytics_storage: "denied",
  };
}

/**
 * @param {{ analytics?: boolean, advertising?: boolean } | null | undefined} consent
 */
export function consentToGoogleUpdate(consent) {
  const analytics = consent?.analytics === true;
  const advertising = consent?.advertising === true;
  return {
    analytics_storage: analytics ? "granted" : "denied",
    ad_storage: advertising ? "granted" : "denied",
    ad_user_data: advertising ? "granted" : "denied",
    ad_personalization: advertising ? "granted" : "denied",
  };
}

export function ensureGtagStub() {
  if (typeof window === "undefined") return;
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== "function") {
    window.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer.push(arguments);
    };
  }
}

/**
 * @param {{ analytics?: boolean, advertising?: boolean } | null | undefined} consent
 */
export function applyGoogleConsentUpdate(consent) {
  if (typeof window === "undefined") return;
  ensureGtagStub();
  window.gtag("consent", "update", consentToGoogleUpdate(consent));
}

function cookieDomainCandidates() {
  if (typeof window === "undefined") return [];
  const host = window.location.hostname;
  const parts = host.split(".").filter(Boolean);
  const domains = [host, `.${host}`];
  if (parts.length >= 2) {
    domains.push(`.${parts.slice(-2).join(".")}`);
  }
  return [...new Set(domains)];
}

function expireCookie(name, domain) {
  const base = `${name}=; Max-Age=0; path=/; SameSite=Lax`;
  document.cookie = domain ? `${base}; domain=${domain}` : base;
}

/** Borra cookies típicas de GA / Google Ads / Meta en el navegador. */
export function clearVendorTrackingCookies() {
  if (typeof document === "undefined") return;

  const names = document.cookie
    .split(";")
    .map((part) => part.trim().split("=")[0])
    .filter(Boolean);

  const toDelete = names.filter((name) =>
    VENDOR_COOKIE_PREFIXES.some(
      (prefix) => name === prefix || name.startsWith(`${prefix}_`) || name.startsWith(prefix),
    ),
  );

  // Nombres conocidos aunque aún no existan en document.cookie
  for (const known of ["_ga", "_gid", "_gat", "_gcl_au", "_gcl_aw", "_fbp", "_fbc"]) {
    if (!toDelete.includes(known)) toDelete.push(known);
  }

  const domains = [undefined, ...cookieDomainCandidates()];
  for (const name of toDelete) {
    for (const domain of domains) {
      expireCookie(name, domain);
    }
  }
}

function clearCookiesByPredicate(predicate) {
  if (typeof document === "undefined") return;
  const names = document.cookie
    .split(";")
    .map((part) => part.trim().split("=")[0])
    .filter(Boolean);
  const domains = [undefined, ...cookieDomainCandidates()];
  for (const name of names) {
    if (!predicate(name)) continue;
    for (const domain of domains) {
      expireCookie(name, domain);
    }
  }
}

/**
 * Actualiza Consent Mode y borra cookies de las categorías retiradas.
 * @param {{ analytics?: boolean, advertising?: boolean } | null | undefined} consent
 */
export function applyConsentChange(consent) {
  const next = consent || { analytics: false, advertising: false };
  applyGoogleConsentUpdate(next);

  if (!next.analytics && !next.advertising) {
    clearVendorTrackingCookies();
    return;
  }

  const domains = [undefined, ...cookieDomainCandidates()];
  if (!next.analytics) {
    clearCookiesByPredicate(
      (name) =>
        name === "_ga" ||
        name.startsWith("_ga_") ||
        name === "_gid" ||
        name.startsWith("_gat"),
    );
    for (const name of ["_ga", "_gid", "_gat"]) {
      for (const domain of domains) expireCookie(name, domain);
    }
  }
  if (!next.advertising) {
    clearCookiesByPredicate(
      (name) =>
        name.startsWith("_gcl") ||
        name.startsWith("_gac") ||
        name === "_fbp" ||
        name === "_fbc",
    );
    for (const name of ["_gcl_au", "_gcl_aw", "_fbp", "_fbc"]) {
      for (const domain of domains) expireCookie(name, domain);
    }
  }
}

function hasAnalyticsConsent(consent = readCookieConsent()) {
  return hasValidConsentDecision(consent) && consent.analytics === true;
}

function hasAdvertisingConsent(consent = readCookieConsent()) {
  return hasValidConsentDecision(consent) && consent.advertising === true;
}

/**
 * Evento de analítica/publicidad. No-op sin consentimiento.
 * @param {string} name
 * @param {Record<string, unknown>} [params]
 */
export function trackEvent(name, params = {}) {
  if (typeof window === "undefined" || !name) return;
  const consent = readCookieConsent();
  if (!hasAnalyticsConsent(consent) && !hasAdvertisingConsent(consent)) {
    return;
  }

  ensureGtagStub();
  const safeParams = { ...params };
  // Nunca enviar PII explícita
  delete safeParams.email;
  delete safeParams.phone;
  delete safeParams.telefono;
  delete safeParams.nombre;
  delete safeParams.name;
  delete safeParams.user_data;

  if (typeof window.gtag === "function") {
    window.gtag("event", name, safeParams);
  }

  // Meta Pixel (solo si hay publicidad y fbq cargado)
  if (hasAdvertisingConsent(consent) && typeof window.fbq === "function") {
    if (name === "sign_up") {
      window.fbq("track", "CompleteRegistration");
    } else if (name === "begin_checkout") {
      window.fbq("track", "InitiateCheckout", {
        value: safeParams.value,
        currency: safeParams.currency,
      });
    } else if (name === "purchase") {
      window.fbq("track", "Purchase", {
        value: safeParams.value,
        currency: safeParams.currency,
      });
    }
  }
}

/**
 * Page view solo en rutas públicas, con path saneado.
 * @param {string} pathname
 */
export function trackPageView(pathname) {
  if (typeof window === "undefined") return;
  const consent = readCookieConsent();
  if (!hasAnalyticsConsent(consent)) return;
  if (isAnalyticsPathExcluded(pathname)) return;

  const page_path = sanitizeAnalyticsPath(pathname);
  ensureGtagStub();
  window.gtag("event", "page_view", { page_path });
}

export function getAnalyticsEnvIds() {
  return {
    gaId: process.env.NEXT_PUBLIC_GA_ID || "",
    gadsId: process.env.NEXT_PUBLIC_GADS_ID || "",
    metaPixelId: process.env.NEXT_PUBLIC_META_PIXEL_ID || "",
  };
}
