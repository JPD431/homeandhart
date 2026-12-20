import { describe, expect, it, vi } from "vitest";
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
  hasValidConsentDecision: () => true,
  readCookieConsent: () => ({ analytics: true, advertising: true }),
}));

import WhatsAppButton, {
  buildWhatsAppHref,
} from "@/app/components/WhatsAppButton";

describe("WhatsAppButton", () => {
  it("buildWhatsAppHref incluye número y texto codificado", () => {
    const msg = translations.es.whatsappFab.mensaje;
    const href = buildWhatsAppHref(WHATSAPP_ATENCION_DIGITS, msg);
    expect(href).toContain("34663670742");
    expect(href).toContain(`text=${encodeURIComponent(msg)}`);
    expect(href.startsWith("https://wa.me/34663670742?")).toBe(true);
  });

  it("renderiza enlace wa.me con target _blank y rel noopener noreferrer", () => {
    const html = renderToStaticMarkup(createElement(WhatsAppButton));
    expect(html).toContain("34663670742");
    expect(html).toContain(
      encodeURIComponent(translations.es.whatsappFab.mensaje),
    );
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain(translations.es.whatsappFab.ariaLabel);
  });

  it("no se renderiza con número vacío", () => {
    const html = renderToStaticMarkup(
      createElement(WhatsAppButton, { phoneDigits: "" }),
    );
    expect(html).toBe("");
  });
});
