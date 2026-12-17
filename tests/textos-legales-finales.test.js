import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DATE_MARKER,
  applyLegalPublishedDate,
  getLegalPageContent,
  legalMarkdownPath,
  loadLegalMarkdown,
  sha256Hex,
} from "@/app/lib/legal-markdown";
import {
  LEGAL_DOCS_VERSION,
  LEGAL_FINAL,
  LEGAL_PAGE_TO_DOCUMENT,
  LEGAL_PUBLISHED_AT,
  formatLegalPublishedDateEs,
} from "@/app/lib/legal-versions";
import { COOKIE_NOTICE_VERSION } from "@/app/lib/cookie-notice";

const PAGES = [
  "terminos",
  "privacidad",
  "cancelaciones",
  "cookies",
  "aviso",
];

describe("textos legales finales 2026-12", () => {
  it("versión y publicación vigentes", () => {
    expect(LEGAL_DOCS_VERSION).toBe("2026-12");
    expect(LEGAL_PUBLISHED_AT).toBe("2026-12-17");
    expect(LEGAL_FINAL).toBe(true);
    expect(COOKIE_NOTICE_VERSION).toBe(LEGAL_DOCS_VERSION);
    expect(formatLegalPublishedDateEs()).toBe("17 de diciembre de 2026");
  });

  it("aviso_legal es el fichero de la página /legal/aviso", () => {
    expect(LEGAL_PAGE_TO_DOCUMENT.aviso).toBe("aviso_legal");
    expect(legalMarkdownPath("aviso")).toMatch(/aviso_legal\.es\.md$/);
  });

  it.each(PAGES)(
    "página %s lee su .md, sustituye la fecha y no deja el marcador",
    (pageKey) => {
      const loaded = loadLegalMarkdown(pageKey);
      expect(loaded.raw).toContain(DATE_MARKER);
      expect(loaded.sha256).toBe(sha256Hex(loaded.raw));

      const fileOnDisk = readFileSync(loaded.filePath, "utf8");
      const scriptHash = createHash("sha256")
        .update(fileOnDisk, "utf8")
        .digest("hex");
      expect(loaded.sha256).toBe(scriptHash);

      const content = getLegalPageContent(pageKey);
      expect(content.html.length).toBeGreaterThan(100);
      expect(content.hasDateMarkerLeftover).toBe(false);
      expect(content.withDate).not.toContain(DATE_MARKER);
      expect(content.withDate).toContain("17 de diciembre de 2026");
      expect(content.html).not.toContain(DATE_MARKER);
      expect(content.html).toContain("17 de diciembre de 2026");
      expect(content.title).toBeTruthy();
    },
  );

  it("applyLegalPublishedDate no muta el fichero en disco", () => {
    const loaded = loadLegalMarkdown("cookies");
    const before = readFileSync(loaded.filePath, "utf8");
    applyLegalPublishedDate(before);
    const after = readFileSync(loaded.filePath, "utf8");
    expect(after).toBe(before);
    expect(before).toContain(DATE_MARKER);
  });

  it("páginas legales ya no tienen TODO(LEGAL) ni PLACEHOLDER", () => {
    for (const page of PAGES) {
      const src = readFileSync(
        join(process.cwd(), `app/[lang]/legal/${page}/page.js`),
        "utf8",
      );
      expect(src).not.toMatch(/TODO\(LEGAL\)/);
      expect(src).not.toMatch(/PLACEHOLDER/);
      expect(src).toMatch(/getLegalPageContent/);
    }
  });

  it("ConsentGate pide nueva versión de Condiciones", () => {
    const gate = readFileSync(
      join(process.cwd(), "app/components/LegalConsentGate.js"),
      "utf8",
    );
    const fields = readFileSync(
      join(process.cwd(), "app/components/RegistrationConsentsFields.js"),
      "utf8",
    );
    const i18n = readFileSync(
      join(process.cwd(), "app/lib/i18n.js"),
      "utf8",
    );
    expect(gate).toMatch(/mode="reaceptacion"/);
    expect(fields).toMatch(/consentNuevaVersionA/);
    expect(i18n).toMatch(
      'He leído y acepto la nueva versión de las "',
    );
    expect(i18n).toMatch(
      'consentNuevaVersionLinkTerminos: "Condiciones generales de uso"',
    );
  });
});
