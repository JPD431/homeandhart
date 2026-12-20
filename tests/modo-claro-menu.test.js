import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("modo claro forzado (menú móvil)", () => {
  it("globals.css declara color-scheme: light y no tiene prefers-color-scheme dark", () => {
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
    expect(css).toMatch(/color-scheme:\s*light/);
    expect(css).not.toMatch(/prefers-color-scheme:\s*dark/);
  });

  it("el botón ☰ del Navbar tiene color #1d4f91", () => {
    const src = readFileSync(
      join(process.cwd(), "app/components/Navbar.js"),
      "utf8",
    );
    expect(src).toMatch(/☰/);
    expect(src).toMatch(/color:\s*["']#1d4f91["']/);
  });
});
