import { describe, expect, it } from "vitest";
import { LEGAL_DOCS_VERSION } from "@/app/lib/legal-versions";
import { getNifCifInlineError, isValidSpanishNifCif } from "@/app/lib/nif-cif";
import {
  buildProviderDeclarationConsentRows,
  profileNeedsProviderDeclarations,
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
      consents: ALL,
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
      consents: ALL,
    });
    expect(isValidSpanishNifCif("B12345674")).toBe(true);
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
});
