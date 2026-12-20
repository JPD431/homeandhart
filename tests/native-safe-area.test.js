import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("native-app safe-area (sin franja doble)", () => {
  const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");

  it("no aplica padding-top de safe-area en body (evita doble margen)", () => {
    expect(css).toMatch(
      /html\.native-app\s+body\s*\{[^}]*padding-top:\s*0/,
    );
  });

  it("sticky/fixed top-0 usan padding-top de safe-area con top: 0", () => {
    expect(css).toMatch(
      /html\.native-app\s+\.sticky\.top-0\s*\{[^}]*top:\s*0[^}]*padding-top:\s*var\(--safe-area-top\)/s,
    );
    expect(css).toMatch(
      /html\.native-app\s+\.fixed\.inset-x-0\.top-0\s*\{[^}]*top:\s*0[^}]*padding-top:\s*var\(--safe-area-top\)/s,
    );
  });

  it("no vuelve a desplazar sticky con top: var(--safe-area-top)", () => {
    const stickyBlock = css.match(
      /html\.native-app\s+\.sticky\.top-0\s*\{[^}]+\}/s,
    )?.[0];
    expect(stickyBlock).toBeTruthy();
    expect(stickyBlock).toMatch(/^\s*top:\s*0\s*;/m);
    expect(stickyBlock).not.toMatch(/^\s*top:\s*var\(--safe-area-top\)/m);
  });
});

