import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("iOS input zoom guard", () => {
  it("globals.css fuerza font-size 16px en inputs en móvil", () => {
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
    expect(css).toMatch(/@media\s*\(\s*max-width:\s*1023px\s*\)/);
    expect(css).toMatch(/input\s*,\s*select\s*,\s*textarea/);
    expect(css).toMatch(/font-size:\s*16px\s*!important/);
    expect(css).not.toMatch(/maximum-scale\s*=\s*1/);
    expect(css).not.toMatch(/user-scalable\s*=\s*no/);
  });
});
