import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/app/lib/LangContext", () => ({
  useLang: () => ({ lang: "es", setLang: () => {} }),
}));

import ProviderDeclarationsForm, {
  postProviderDeclarations,
} from "@/app/components/ProviderDeclarationsForm";

describe("ProviderDeclarationsForm (sin form anidado)", () => {
  it("renderiza div + botón type=button, no <form> ni type=submit", () => {
    const html = renderToStaticMarkup(
      createElement(ProviderDeclarationsForm, { onCompleted: () => {} }),
    );
    expect(html).not.toMatch(/<form\b/i);
    expect(html).toMatch(/type="button"/);
    expect(html).not.toMatch(/type="submit"/);
    expect(html).toContain('data-testid="provider-declarations"');
  });

  it("muestra el aviso de seguro de responsabilidad civil sin casilla", () => {
    const html = renderToStaticMarkup(
      createElement(ProviderDeclarationsForm, { onCompleted: () => {} }),
    );
    expect(html).toContain("seguro de responsabilidad civil");
    expect(html).toContain("no lo exige ni lo contrata");
    expect(html).not.toMatch(/id="provider-seguro-rc"/i);
  });

  it("muestra casillas verticales solo para verticales pendientes", () => {
    const withVertical = renderToStaticMarkup(
      createElement(ProviderDeclarationsForm, {
        onCompleted: () => {},
        verticales: ["alojamiento", "ninos"],
        acceptedDocumentTypes: ["derecho_alojamiento"],
        requireProfileFields: false,
      }),
    );
    expect(withVertical).toContain('id="provider-requisitos_legales_ninos"');
    expect(withVertical).not.toContain('id="provider-derecho_alojamiento"');
    expect(withVertical).toContain(
      "requisitos legales para prestar el servicio que ofrezco",
    );
    expect(withVertical).not.toContain("cuidar de menores");

    const none = renderToStaticMarkup(
      createElement(ProviderDeclarationsForm, {
        onCompleted: () => {},
        verticales: ["alojamiento"],
        acceptedDocumentTypes: ["derecho_alojamiento"],
        requireProfileFields: false,
      }),
    );
    expect(none).not.toContain('id="provider-derecho_alojamiento"');
  });
});

describe("postProviderDeclarations", () => {
  it("hace POST a /api/auth/provider-declarations (no al handleSubmit del perfil)", async () => {
    const fetchImpl = vi.fn(async (url, init) => {
      expect(url).toBe("/api/auth/provider-declarations");
      expect(init.method).toBe("POST");
      const body = JSON.parse(init.body);
      expect(body.tipo_proveedor).toBe("particular");
      expect(body.veracidad_normativa).toBe(true);
      return {
        ok: true,
        json: async () => ({
          success: true,
          tipo_proveedor: "particular",
          nif_cif: null,
          nombre_comercial: null,
        }),
      };
    });

    const data = await postProviderDeclarations(
      {
        tipo_proveedor: "particular",
        nif_cif: "",
        nombre_comercial: "",
        veracidad_normativa: true,
        stripe_connect: true,
        responsabilidad_fiscal: true,
      },
      fetchImpl,
    );

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(data.tipo_proveedor).toBe("particular");
  });

  it("propaga error HTTP del endpoint de declaraciones", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: "Faltan casillas" }),
    }));

    await expect(
      postProviderDeclarations(
        {
          tipo_proveedor: "particular",
          veracidad_normativa: false,
          stripe_connect: false,
          responsabilidad_fiscal: false,
        },
        fetchImpl,
      ),
    ).rejects.toThrow(/Faltan casillas/);
  });
});
