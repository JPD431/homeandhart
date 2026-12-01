import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COOKIE_NOTICE_STORAGE_KEY,
  COOKIE_NOTICE_VERSION,
  buildConsentChoice,
  hasValidConsentDecision,
  readCookieConsent,
  saveCookieConsent,
} from "@/app/lib/cookie-notice";
import {
  applyConsentChange,
  consentToGoogleUpdate,
  getDefaultGoogleConsent,
  isAnalyticsPathExcluded,
  sanitizeAnalyticsPath,
  trackEvent,
  trackPageView,
} from "@/app/lib/analytics";

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

describe("cookie consent storage", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("window", {
      localStorage: globalThis.localStorage,
      dispatchEvent: () => true,
      dataLayer: [],
      gtag: undefined,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sin decisión previa → null / inválido", () => {
    expect(readCookieConsent()).toBeNull();
    expect(hasValidConsentDecision()).toBe(false);
  });

  it("aceptar todo guarda analytics y advertising true", () => {
    const next = saveCookieConsent({ analytics: true, advertising: true });
    expect(next.version).toBe(COOKIE_NOTICE_VERSION);
    expect(next.analytics).toBe(true);
    expect(next.advertising).toBe(true);
    expect(typeof next.decided_at).toBe("string");
    expect(hasValidConsentDecision(next)).toBe(true);
    expect(JSON.parse(localStorage.getItem(COOKIE_NOTICE_STORAGE_KEY))).toEqual(
      next,
    );
  });

  it("rechazar todo guarda ambos false", () => {
    const next = saveCookieConsent({ analytics: false, advertising: false });
    expect(next.analytics).toBe(false);
    expect(next.advertising).toBe(false);
    expect(hasValidConsentDecision(next)).toBe(true);
  });

  it("versión distinta vuelve a pedir consentimiento", () => {
    localStorage.setItem(
      COOKIE_NOTICE_STORAGE_KEY,
      JSON.stringify({
        version: "legacy-0",
        analytics: true,
        advertising: true,
        decided_at: new Date().toISOString(),
      }),
    );
    expect(hasValidConsentDecision(readCookieConsent())).toBe(false);
  });

  it("formato antiguo accepted:true no cuenta como decisión", () => {
    localStorage.setItem(
      COOKIE_NOTICE_STORAGE_KEY,
      JSON.stringify({ accepted: true, version: COOKIE_NOTICE_VERSION }),
    );
    expect(readCookieConsent()).toBeNull();
    expect(hasValidConsentDecision()).toBe(false);
  });

  it("buildConsentChoice incluye versión actual", () => {
    const built = buildConsentChoice({ analytics: true, advertising: false });
    expect(built).toMatchObject({
      version: COOKIE_NOTICE_VERSION,
      analytics: true,
      advertising: false,
    });
  });
});

describe("Google Consent Mode defaults / updates", () => {
  it("default denied en las 4 claves v2", () => {
    expect(getDefaultGoogleConsent()).toEqual({
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "denied",
    });
  });

  it("aceptar analytics/publicidad → granted selectivo", () => {
    expect(
      consentToGoogleUpdate({ analytics: true, advertising: false }),
    ).toEqual({
      analytics_storage: "granted",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
    });
    expect(
      consentToGoogleUpdate({ analytics: true, advertising: true }),
    ).toEqual({
      analytics_storage: "granted",
      ad_storage: "granted",
      ad_user_data: "granted",
      ad_personalization: "granted",
    });
  });

  it("retirar consentimiento → denied", () => {
    expect(
      consentToGoogleUpdate({ analytics: false, advertising: false }),
    ).toEqual(getDefaultGoogleConsent());
  });
});

describe("sanitizeAnalyticsPath + rutas excluidas", () => {
  it("quita idioma, query y UUID", () => {
    expect(
      sanitizeAnalyticsPath(
        "/es/anuncio/a1b2c3d4-e5f6-4789-a012-3456789abcde?email=a@b.com",
      ),
    ).toBe("/anuncio/[id]");
  });

  it("marca IDs numéricos largos", () => {
    expect(sanitizeAnalyticsPath("/en/anuncio/1234567")).toBe("/anuncio/[id]");
  });

  it("rutas privadas excluidas", () => {
    for (const path of [
      "/familia",
      "/es/chat/abc",
      "/dashboard",
      "/admin/usuarios",
      "/editar-perfil",
      "/ser-proveedor",
      "/subir-dni",
      "/completar-perfil",
      "/pasaporte",
      "/reserva/uuid-here",
      "/resena/x",
      "/confirmar-servicio/1",
    ]) {
      expect(isAnalyticsPathExcluded(path), path).toBe(true);
    }
  });

  it("rutas públicas permitidas", () => {
    for (const path of [
      "/",
      "/es",
      "/buscar",
      "/anuncio/a1b2c3d4-e5f6-4789-a012-3456789abcde",
      "/blog/hola",
      "/registro",
      "/reservar/a1b2c3d4-e5f6-4789-a012-3456789abcde",
    ]) {
      expect(isAnalyticsPathExcluded(path), path).toBe(false);
    }
  });
});

describe("trackEvent / trackPageView sin consentimiento", () => {
  let gtag;

  beforeEach(() => {
    gtag = vi.fn();
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("document", {
      cookie: "",
    });
    vi.stubGlobal("window", {
      localStorage: globalThis.localStorage,
      dispatchEvent: () => true,
      dataLayer: [],
      gtag,
      location: { hostname: "homeandheart.es" },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("no envía eventos sin consentimiento", () => {
    trackEvent("sign_up", { method: "email" });
    trackPageView("/buscar");
    expect(gtag).not.toHaveBeenCalled();
  });

  it("con analytics envía eventos y page_view públicos", () => {
    saveCookieConsent({ analytics: true, advertising: false });
    trackEvent("begin_checkout", { value: 10, currency: "EUR" });
    expect(gtag).toHaveBeenCalledWith(
      "event",
      "begin_checkout",
      expect.objectContaining({ value: 10, currency: "EUR" }),
    );

    gtag.mockClear();
    trackPageView("/es/buscar?q=madrid");
    expect(gtag).toHaveBeenCalledWith("event", "page_view", {
      page_path: "/buscar",
    });

    gtag.mockClear();
    trackPageView("/dashboard");
    expect(gtag).not.toHaveBeenCalled();
  });

  it("retirar consentimiento actualiza a denied y limpia cookies vendor", () => {
    document.cookie = "_ga=GA1.1.x; _fbp=fb.1.x";
    const expireCalls = [];
    Object.defineProperty(document, "cookie", {
      configurable: true,
      get() {
        return "_ga=GA1.1.x; _fbp=fb.1.x";
      },
      set(v) {
        expireCalls.push(v);
      },
    });

    saveCookieConsent({ analytics: true, advertising: true });
    applyConsentChange({ analytics: false, advertising: false });

    expect(gtag).toHaveBeenCalledWith(
      "consent",
      "update",
      getDefaultGoogleConsent(),
    );
    expect(expireCalls.some((c) => c.startsWith("_ga="))).toBe(true);
    expect(expireCalls.some((c) => c.startsWith("_fbp="))).toBe(true);
  });
});
