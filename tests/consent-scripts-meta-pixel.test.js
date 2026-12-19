import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildMetaPixelBootstrapHtml,
  isNumericMetaPixelId,
  shouldLoadMetaPixel,
} from "@/app/components/ConsentScripts";

describe("Meta Pixel bootstrap", () => {
  it("isNumericMetaPixelId solo acepta dígitos", () => {
    expect(isNumericMetaPixelId("1234567890")).toBe(true);
    expect(isNumericMetaPixelId("12ab")).toBe(false);
    expect(isNumericMetaPixelId("")).toBe(false);
    expect(isNumericMetaPixelId(null)).toBe(false);
  });

  it("buildMetaPixelBootstrapHtml incluye fbq('init', ...) con el ID", () => {
    const html = buildMetaPixelBootstrapHtml("9876543210", {
      sendPageView: true,
    });
    expect(html).toContain("fbq('init', \"9876543210\")");
    expect(html).toContain("fbq('track','PageView')");
    expect(html).toContain("fbevents.js");
    expect(html).not.toMatch(/\bem\s*:|\bph\s*:|\bfn\s*:/i);
  });

  it("sin PageView si sendPageView es false", () => {
    const html = buildMetaPixelBootstrapHtml("9876543210", {
      sendPageView: false,
    });
    expect(html).toContain("fbq('init', \"9876543210\")");
    expect(html).not.toContain("fbq('track','PageView')");
  });

  it("no se carga sin consentimiento de publicidad o con ID no numérico", () => {
    expect(
      shouldLoadMetaPixel({ advertising: true, metaPixelId: "1234567890" }),
    ).toBe(true);
    expect(
      shouldLoadMetaPixel({ advertising: false, metaPixelId: "1234567890" }),
    ).toBe(false);
    expect(
      shouldLoadMetaPixel({ advertising: true, metaPixelId: "abc" }),
    ).toBe(false);
    expect(shouldLoadMetaPixel({ advertising: true, metaPixelId: "" })).toBe(
      false,
    );
  });

  it("ConsentScripts inyecta init en el inline y ya no usa onReady/initMetaPixel", () => {
    const src = readFileSync(
      join(process.cwd(), "app/components/ConsentScripts.js"),
      "utf8",
    );
    expect(src).toMatch(/buildMetaPixelBootstrapHtml/);
    expect(src).toMatch(/fbq\('init'/);
    expect(src).not.toMatch(/onReady=\{initMetaPixel\}/);
    expect(src).not.toMatch(/function initMetaPixel/);
  });
});
