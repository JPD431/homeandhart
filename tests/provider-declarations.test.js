import { describe, expect, it } from "vitest";
import { LEGAL_DOCS_VERSION } from "@/app/lib/legal-versions";
import { getNifCifInlineError, isValidSpanishNifCif } from "@/app/lib/nif-cif";
import {
  VERTICAL_DECLARATION_TYPES,
  buildProviderDeclarationConsentRows,
  getMissingVerticalDeclarationTypes,
  getRequiredVerticalDeclarationTypes,
  needsAnyProviderDeclarations,
  needsVerticalProviderDeclarations,
  profileNeedsProviderDeclarations,
  shouldShowCreateVerticalDeclaration,
  validateProviderDeclarations,
} from "@/app/lib/provider-declarations";

const ALL = {
  veracidad_normativa: true,
  stripe_connect: true,
  responsabilidad_fiscal: true,
};

describe("profileNeedsProviderDeclarations", () => {
  it("necesita declaraciones si falta tipo", () => {
    expect(profileNeedsProviderDeclarations({})).toBe(true);
    expect(profileNeedsProviderDeclarations(null)).toBe(true);
  });

  it("particular completo no necesita", () => {
    expect(
      profileNeedsProviderDeclarations({ tipo_proveedor: "particular" }),
    ).toBe(false);
  });

  it("profesional sin NIF sí necesita", () => {
    expect(
      profileNeedsProviderDeclarations({ tipo_proveedor: "profesional" }),
    ).toBe(true);
    expect(
      profileNeedsProviderDeclarations({
        tipo_proveedor: "profesional",
        nif_cif: "12345678Z",
      }),
    ).toBe(false);
  });
});

describe("validateProviderDeclarations", () => {
  it("falla sin tipo o sin casillas", () => {
    expect(validateProviderDeclarations({ ...ALL }).ok).toBe(false);
    expect(
      validateProviderDeclarations({
        tipo_proveedor: "particular",
      }).missing,
    ).toEqual([
      "veracidad_normativa",
      "stripe_connect",
      "responsabilidad_fiscal",
    ]);
  });

  it("particular sin NIF OK", () => {
    expect(
      validateProviderDeclarations({
        tipo_proveedor: "particular",
        ...ALL,
      }),
    ).toEqual({
      ok: true,
      tipo_proveedor: "particular",
      nif_cif: null,
      nombre_comercial: null,
      consents: { ...ALL, autorizacion_publicidad: false },
      skipProfileFields: false,
    });
  });

  it("profesional exige NIF/CIF válido", () => {
    expect(
      validateProviderDeclarations({
        tipo_proveedor: "profesional",
        nif_cif: "1234",
        ...ALL,
      }).ok,
    ).toBe(false);
    expect(
      validateProviderDeclarations({
        tipo_proveedor: "profesional",
        nif_cif: "12345678Z",
        ...ALL,
      }),
    ).toEqual({
      ok: true,
      tipo_proveedor: "profesional",
      nif_cif: "12345678Z",
      nombre_comercial: null,
      consents: { ...ALL, autorizacion_publicidad: false },
      skipProfileFields: false,
    });
    expect(isValidSpanishNifCif("B12345674")).toBe(true);
  });

  it("autorizacion_publicidad opcional se incluye en filas si está marcada", () => {
    const validated = validateProviderDeclarations({
      tipo_proveedor: "particular",
      ...ALL,
      autorizacion_publicidad: true,
    });
    expect(validated.ok).toBe(true);
    expect(validated.consents.autorizacion_publicidad).toBe(true);
    const rows = buildProviderDeclarationConsentRows("u1", validated, {
      source: "api",
      ipAddress: "1.2.3.4",
      acceptedAt: "2026-12-13T12:00:00.000Z",
    });
    expect(rows.map((r) => r.document_type)).toContain(
      "autorizacion_publicidad",
    );
    expect(rows.every((r) => r.source === "api")).toBe(true);
  });

  it("exige declaraciones verticales pendientes", () => {
    const r = validateProviderDeclarations(
      {
        tipo_proveedor: "particular",
        ...ALL,
      },
      {
        requiredVerticalTypes: [VERTICAL_DECLARATION_TYPES.alojamiento],
      },
    );
    expect(r.ok).toBe(false);
    expect(r.missing).toContain("derecho_alojamiento");

    const ok = validateProviderDeclarations(
      {
        tipo_proveedor: "particular",
        ...ALL,
        derecho_alojamiento: true,
      },
      {
        requiredVerticalTypes: [VERTICAL_DECLARATION_TYPES.alojamiento],
      },
    );
    expect(ok.ok).toBe(true);
    expect(ok.consents.derecho_alojamiento).toBe(true);
  });

  it("solo verticales con skipProfileFields", () => {
    const fail = validateProviderDeclarations(
      {},
      {
        skipProfileFields: true,
        requiredVerticalTypes: [VERTICAL_DECLARATION_TYPES.ninos],
      },
    );
    expect(fail.ok).toBe(false);
    expect(fail.missing).toEqual(["requisitos_legales_ninos"]);

    const ok = validateProviderDeclarations(
      { requisitos_legales_ninos: true },
      {
        skipProfileFields: true,
        requiredVerticalTypes: [VERTICAL_DECLARATION_TYPES.ninos],
      },
    );
    expect(ok).toEqual({
      ok: true,
      tipo_proveedor: null,
      nif_cif: null,
      nombre_comercial: null,
      consents: { requisitos_legales_ninos: true },
      skipProfileFields: true,
    });
  });

  it("nombre comercial opcional: vacío o con valor", () => {
    expect(
      validateProviderDeclarations({
        tipo_proveedor: "profesional",
        nif_cif: "12345678Z",
        nombre_comercial: "  ",
        ...ALL,
      }),
    ).toMatchObject({
      ok: true,
      nombre_comercial: null,
    });
    expect(
      validateProviderDeclarations({
        tipo_proveedor: "profesional",
        nif_cif: "12345678Z",
        nombre_comercial: "  Casa Luna  ",
        ...ALL,
      }),
    ).toMatchObject({
      ok: true,
      nombre_comercial: "Casa Luna",
    });
    expect(
      validateProviderDeclarations({
        tipo_proveedor: "particular",
        nombre_comercial: "Ignorado S.L.",
        ...ALL,
      }),
    ).toMatchObject({
      ok: true,
      nombre_comercial: null,
    });
  });

  it("nombre comercial demasiado largo falla", () => {
    const r = validateProviderDeclarations({
      tipo_proveedor: "profesional",
      nif_cif: "12345678Z",
      nombre_comercial: "x".repeat(121),
      ...ALL,
    });
    expect(r.ok).toBe(false);
    expect(r.missing).toContain("nombre_comercial");
  });
});

describe("getNifCifInlineError", () => {
  it("no muestra error mientras escribe menos de 9 caracteres", () => {
    expect(getNifCifInlineError("1234", { blurred: false })).toBeNull();
    expect(getNifCifInlineError("12345678", { blurred: false })).toBeNull();
  });

  it("vacío solo tras blur", () => {
    expect(getNifCifInlineError("", { blurred: false })).toBeNull();
    expect(getNifCifInlineError("   ", { blurred: true })).toBe("empty");
  });

  it("inválido tras blur o con ≥9 caracteres; válido limpia el error", () => {
    expect(getNifCifInlineError("12345678A", { blurred: false })).toBe(
      "invalid",
    );
    expect(getNifCifInlineError("1234", { blurred: true })).toBe("invalid");
    expect(getNifCifInlineError("12345678Z", { blurred: true })).toBeNull();
    expect(getNifCifInlineError("12345678Z", { blurred: false })).toBeNull();
  });
});

describe("vertical declaration helpers", () => {
  it("mapea verticales a document_type", () => {
    expect(getRequiredVerticalDeclarationTypes(["alojamiento", "ninos"])).toEqual(
      ["derecho_alojamiento", "requisitos_legales_ninos"],
    );
    expect(
      getMissingVerticalDeclarationTypes(
        ["alojamiento", "mascotas"],
        ["derecho_alojamiento"],
      ),
    ).toEqual(["requisitos_legales_mascotas"]);
    expect(
      needsVerticalProviderDeclarations(["ninos"], ["requisitos_legales_ninos"]),
    ).toBe(false);
    expect(needsVerticalProviderDeclarations(["ninos"], [])).toBe(true);
  });

  it("needsAnyProviderDeclarations combina perfil y verticales", () => {
    expect(
      needsAnyProviderDeclarations(
        { tipo_proveedor: "particular" },
        ["alojamiento"],
        [],
      ),
    ).toBe(true);
    expect(
      needsAnyProviderDeclarations(
        { tipo_proveedor: "particular" },
        ["alojamiento"],
        ["derecho_alojamiento"],
      ),
    ).toBe(false);
    expect(
      needsAnyProviderDeclarations({}, ["alojamiento"], ["derecho_alojamiento"]),
    ).toBe(true);
  });

  it("shouldShowCreateVerticalDeclaration solo tras elegir vertical pendiente", () => {
    expect(
      shouldShowCreateVerticalDeclaration(false, "alojamiento", []),
    ).toBe(false);
    expect(
      shouldShowCreateVerticalDeclaration(true, "alojamiento", []),
    ).toBe(true);
    expect(
      shouldShowCreateVerticalDeclaration(true, "ninos", [
        "requisitos_legales_ninos",
      ]),
    ).toBe(false);
    expect(
      shouldShowCreateVerticalDeclaration(true, "mascotas", [
        "derecho_alojamiento",
      ]),
    ).toBe(true);
  });
});

describe("buildProviderDeclarationConsentRows", () => {
  it("crea 3 filas con source api e IP", () => {
    const validated = validateProviderDeclarations({
      tipo_proveedor: "particular",
      ...ALL,
    });
    const rows = buildProviderDeclarationConsentRows("u1", validated, {
      source: "api",
      ipAddress: "203.0.113.1",
      acceptedAt: "2026-12-01T12:00:00.000Z",
    });
    expect(rows.map((r) => r.document_type)).toEqual([
      "veracidad_normativa",
      "stripe_connect",
      "responsabilidad_fiscal",
    ]);
    expect(rows.every((r) => r.source === "api")).toBe(true);
    expect(rows.every((r) => r.ip_address === "203.0.113.1")).toBe(true);
    expect(rows.every((r) => r.document_version === LEGAL_DOCS_VERSION)).toBe(
      true,
    );
  });

  it("añade filas verticales y omite las ya aceptadas", () => {
    const validated = validateProviderDeclarations(
      {
        tipo_proveedor: "particular",
        ...ALL,
        derecho_alojamiento: true,
        requisitos_legales_mascotas: true,
      },
      {
        requiredVerticalTypes: [
          VERTICAL_DECLARATION_TYPES.alojamiento,
          VERTICAL_DECLARATION_TYPES.mascotas,
        ],
      },
    );
    const rows = buildProviderDeclarationConsentRows("u1", validated, {
      source: "api",
      ipAddress: "198.51.100.2",
      alreadyAccepted: ["veracidad_normativa", "derecho_alojamiento"],
    });
    expect(rows.map((r) => r.document_type)).toEqual([
      "stripe_connect",
      "responsabilidad_fiscal",
      "requisitos_legales_mascotas",
    ]);
    expect(rows.every((r) => r.ip_address === "198.51.100.2")).toBe(true);
  });

  it("solo verticales cuando skipProfileFields", () => {
    const validated = validateProviderDeclarations(
      { requisitos_legales_ninos: true },
      {
        skipProfileFields: true,
        requiredVerticalTypes: [VERTICAL_DECLARATION_TYPES.ninos],
      },
    );
    const rows = buildProviderDeclarationConsentRows("u1", validated, {
      source: "api",
      ipAddress: "192.0.2.10",
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].document_type).toBe("requisitos_legales_ninos");
  });
});
