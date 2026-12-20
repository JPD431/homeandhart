import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  brandHeaderHtml,
  emailLayout,
  marketingEmailLayout,
} from "@/app/lib/email-layouts";

describe("logo casa en correos", () => {
  it("existen SVG y PNGs de email generados", () => {
    expect(existsSync(join(process.cwd(), "public/logo-casa.svg"))).toBe(true);
    expect(existsSync(join(process.cwd(), "public/email-logo-casa.png"))).toBe(
      true,
    );
    expect(
      existsSync(join(process.cwd(), "public/email-logo-casa-light.png")),
    ).toBe(true);
  });

  it("logo-casa.svg tiene el path de casa azul y corazón blanco", () => {
    const svg = readFileSync(
      join(process.cwd(), "public/logo-casa.svg"),
      "utf8",
    );
    expect(svg).toContain('fill="#1d4f91"');
    expect(svg).toContain('stroke="#ffffff"');
    expect(svg).toContain('viewBox="0 0 1024 1024"');
  });

  it("brandHeaderHtml transaccional usa email-logo-casa.png y wordmark en fila", () => {
    const html = brandHeaderHtml("transactional");
    expect(html).toContain("/email-logo-casa.png");
    expect(html).not.toContain("/email-logo.png");
    expect(html).toContain('alt="Home&amp;Heart"');
    expect(html).toContain("Georgia");
    expect(html).toContain('color:#1d4f91');
    expect(html).toContain("Home");
    expect(html).toContain("Heart");
    expect(html).toMatch(/role="presentation"/);
    expect(html).toMatch(/width="52"/);
  });

  it("brandHeaderHtml marketing usa email-logo-casa-light.png", () => {
    const html = brandHeaderHtml("marketing");
    expect(html).toContain("/email-logo-casa-light.png");
    expect(html).not.toContain("/email-logo-light.png");
    expect(html).toContain("#ffffff");
  });

  it("layouts de email cablean la cabecera nueva", () => {
    const tx = emailLayout({ title: "t", bodyHtml: "<p>x</p>" });
    const mk = marketingEmailLayout({ title: "t", bodyHtml: "<p>x</p>" });
    expect(tx).toContain("/email-logo-casa.png");
    expect(mk).toContain("/email-logo-casa-light.png");
  });
});
