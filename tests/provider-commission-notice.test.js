import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  COMMISSION_BY_VERTICAL,
  getProviderCommissionRate,
  getProviderPayoutFactor,
} from "@/app/lib/comisiones-vertical";

vi.mock("@/app/lib/LangContext", () => ({
  useLang: () => ({ lang: "es", setLang: () => {} }),
}));

import ProviderCommissionNotice from "@/app/components/ProviderCommissionNotice";

describe("ProviderCommissionNotice", () => {
  it("muestra solo la vertical seleccionada (p. ej. al crear anuncio)", () => {
    const html = renderToStaticMarkup(
      createElement(ProviderCommissionNotice, { verticales: ["mascotas"] }),
    );
    expect(html).toContain("Mascotas");
    expect(html).not.toContain("Alojamiento");
    expect(html).not.toContain("Niñeras");
    const ratePct = Math.round(getProviderCommissionRate("mascotas") * 100);
    expect(html).toContain(`${ratePct} %`);
    const neto = Math.round(100 * getProviderPayoutFactor("mascotas"));
    expect(html).toContain(String(neto));
    expect(html).toMatch(/text-\[#4a4a4a\]/);
  });

  it("lee tasas de comisiones-vertical.js", () => {
    expect(COMMISSION_BY_VERTICAL.alojamiento.provider).toBe(0.11);
    expect(COMMISSION_BY_VERTICAL.mascotas.provider).toBe(0.05);
    expect(COMMISSION_BY_VERTICAL.ninos.provider).toBe(0);
  });

  it("muestra el pie de cupos sin comisión solo si hay alojamiento o mascotas", () => {
    const withPets = renderToStaticMarkup(
      createElement(ProviderCommissionNotice, { verticales: ["mascotas"] }),
    );
    expect(withPets).toMatch(/alojamiento y mascotas|accommodation and pets/i);

    const onlyNinos = renderToStaticMarkup(
      createElement(ProviderCommissionNotice, { verticales: ["ninos"] }),
    );
    expect(onlyNinos).not.toMatch(/alojamiento y mascotas|accommodation and pets/i);
    expect(onlyNinos).not.toMatch(/primeras reservas|first commission-free/i);
  });
});
