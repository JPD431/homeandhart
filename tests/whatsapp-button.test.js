import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { WHATSAPP_ATENCION_DIGITS } from "@/app/lib/contacto";
import { translations } from "@/app/lib/i18n";

vi.mock("@/app/lib/LangContext", () => ({
  useLang: () => ({ lang: "es", setLang: () => {} }),
}));

vi.mock("@/app/lib/use-clean-pathname", () => ({
  useCleanPathname: () => "/",
}));

vi.mock("@/app/lib/cookie-notice", () => ({
  COOKIE_CONSENT_CHANGED_EVENT: "cookie-consent-changed",
  hasValidConsentDecision: vi.fn(() => true),
  readCookieConsent: vi.fn(() => ({ analytics: true, advertising: true })),
}));

import {
  hasValidConsentDecision,
  readCookieConsent,
} from "@/app/lib/cookie-notice";
import WhatsAppButton, {
  WhatsAppFabLink,
  buildWhatsAppHref,
  isCookieBannerLikelyVisible,
} from "@/app/components/WhatsAppButton";

describe("WhatsAppButton", () => {
  beforeEach(() => {
    vi.mocked(hasValidConsentDecision).mockReturnValue(true);
    vi.mocked(readCookieConsent).mockReturnValue({
      analytics: true,
      advertising: true,
    });
    vi.stubGlobal("window", {
      ...globalThis,
      addEventListener: () => {},
      removeEventListener: () => {},
      localStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
      },
    });
  });

  it("buildWhatsAppHref incluye número y texto codificado", () => {
    const msg = translations.es.whatsappFab.mensaje;
    const href = buildWhatsAppHref(WHATSAPP_ATENCION_DIGITS, msg);
    expect(href).toContain("34663670742");
    expect(href).toContain(`text=${encodeURIComponent(msg)}`);
    expect(href.startsWith("https://wa.me/34663670742?")).toBe(true);
  });

  it("render inicial (sin efectos) es vacío → sin mismatch de hidratación", () => {
    const html = renderToStaticMarkup(createElement(WhatsAppButton));
    expect(html).toBe("");
  });

  it("isCookieBannerLikelyVisible según decisión de consentimiento", () => {
    vi.mocked(hasValidConsentDecision).mockReturnValue(true);
    expect(isCookieBannerLikelyVisible()).toBe(false);

    vi.mocked(hasValidConsentDecision).mockReturnValue(false);
    expect(isCookieBannerLikelyVisible()).toBe(true);
  });

  it("WhatsAppFabLink renderiza wa.me con target _blank y rel noopener noreferrer", () => {
    const msg = translations.es.whatsappFab.mensaje;
    const aria = translations.es.whatsappFab.ariaLabel;
    const html = renderToStaticMarkup(
      createElement(WhatsAppFabLink, {
        phoneDigits: WHATSAPP_ATENCION_DIGITS,
        message: msg,
        ariaLabel: aria,
      }),
    );
    expect(html).toContain("34663670742");
    expect(html).toContain(encodeURIComponent(msg));
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain(aria);
    expect(html).toContain("1.25rem");
    expect(html).not.toContain("11.5rem");
  });

  it("no se renderiza con número vacío", () => {
    expect(
      renderToStaticMarkup(createElement(WhatsAppButton, { phoneDigits: "" })),
    ).toBe("");
    expect(
      renderToStaticMarkup(
        createElement(WhatsAppFabLink, {
          phoneDigits: "",
          message: "x",
          ariaLabel: "y",
        }),
      ),
    ).toBe("");
  });
});
