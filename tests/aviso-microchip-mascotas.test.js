import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { translations } from "@/app/lib/i18n";

const RESERVAR_PAGE = join(
  process.cwd(),
  "app/[lang]/reservar/[serviceId]/page.js",
);

describe("aviso microchip mascotas en reservar", () => {
  it("tiene copy ES y EN en i18n.reservar", () => {
    const es = translations.es.reservar.avisoMicrochipMascotas;
    const en = translations.en.reservar.avisoMicrochipMascotas;
    expect(es).toMatch(/microchip/i);
    expect(es).toMatch(/potencialmente peligrosa/i);
    expect(es).toMatch(/propietario del animal/i);
    expect(en).toMatch(/microchip/i);
    expect(en).toMatch(/potentially dangerous/i);
    expect(en).toMatch(/animal's owner/i);
  });

  it("solo se muestra para vertical mascotas, sin casilla", () => {
    const src = readFileSync(RESERVAR_PAGE, "utf8");
    expect(src).toMatch(/avisoMicrochipMascotas/);
    expect(src).toMatch(
      /selectedServices\.some\(\(s\) => s\?\.vertical === "mascotas"\)/,
    );
    expect(src).toMatch(/data-testid="aviso-microchip-mascotas"/);
    const block = src.slice(
      src.indexOf('data-testid="aviso-microchip-mascotas"'),
      src.indexOf('data-testid="aviso-microchip-mascotas"') + 800,
    );
    expect(block).not.toMatch(/type=["']checkbox["']/);
    expect(block).not.toMatch(/<input\b/);
  });
});
