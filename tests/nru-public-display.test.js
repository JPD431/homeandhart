import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getVerifiedNruNumber,
  shouldShowNruVerifiedBadge,
} from "@/app/lib/nru";

const state = vi.hoisted(() => ({ lang: "es" }));

vi.mock("@/app/lib/LangContext", () => ({
  useLang: () => ({ lang: state.lang }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push() {}, refresh() {} }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/lib/supabase", () => ({ supabase: {} }));

import { AnuncioHeading } from "@/app/[lang]/anuncio/AnuncioHeading";

const render = (props) =>
  renderToStaticMarkup(createElement(AnuncioHeading, props));

describe("shouldShowNruVerifiedBadge / getVerifiedNruNumber", () => {
  it("solo con alojamiento + nru_estado verificado + número", () => {
    expect(
      shouldShowNruVerifiedBadge({
        vertical: "alojamiento",
        nru: "ES-12345",
        nru_estado: "verificado",
      }),
    ).toBe(true);
    expect(
      getVerifiedNruNumber({
        vertical: "alojamiento",
        nru: "ES-12345",
        nru_estado: "verificado",
      }),
    ).toBe("ES-12345");

    expect(
      shouldShowNruVerifiedBadge({
        vertical: "alojamiento",
        nru: "ES-12345",
        nru_estado: "pendiente",
      }),
    ).toBe(false);
    expect(
      getVerifiedNruNumber({
        vertical: "alojamiento",
        nru: "ES-12345",
        nru_estado: "pendiente",
      }),
    ).toBeNull();

    expect(
      shouldShowNruVerifiedBadge({
        vertical: "ninos",
        nru: "ES-12345",
        nru_estado: "verificado",
      }),
    ).toBe(false);
  });
});

describe("AnuncioHeading NRU público", () => {
  beforeEach(() => {
    state.lang = "es";
  });

  it("muestra Nº de registro si está verificado", () => {
    const html = render({
      service: {
        id: "s1",
        vertical: "alojamiento",
        titulo: "Piso en Sevilla",
        nru: "ES-AND-12345",
        nru_estado: "verificado",
        cancellation_policy: "flexible",
      },
      profile: { verificado: true },
      accent: "#1d4f91",
    });
    expect(html).toContain("Nº de registro: ES-AND-12345");
  });

  it("no muestra NRU si no está verificado", () => {
    const html = render({
      service: {
        id: "s1",
        vertical: "alojamiento",
        titulo: "Piso en Sevilla",
        nru: "ES-AND-12345",
        nru_estado: "pendiente",
        cancellation_policy: "flexible",
      },
      profile: { verificado: true },
      accent: "#1d4f91",
    });
    expect(html).not.toContain("Nº de registro");
    expect(html).not.toContain("ES-AND-12345");
  });

  it("inglés: Registration no.", () => {
    state.lang = "en";
    const html = render({
      service: {
        id: "s1",
        vertical: "alojamiento",
        titulo: "Flat in Seville",
        nru: "ES-AND-12345",
        nru_estado: "verificado",
        cancellation_policy: "flexible",
      },
      profile: { verificado: true },
      accent: "#1d4f91",
    });
    expect(html).toContain("Registration no.: ES-AND-12345");
  });
});
