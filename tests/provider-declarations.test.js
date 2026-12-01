import { describe, expect, it } from "vitest";
import { LEGAL_DOCS_VERSION } from "@/app/lib/legal-versions";
import { isValidSpanishNifCif } from "@/app/lib/nif-cif";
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
      consents: ALL,
    });
    expect(isValidSpanishNifCif("B12345674")).toBe(true);
  });
});

describe("buildProviderDeclarationConsentRows", () => {
  it("crea 3 filas con source registro e IP", () => {
    const validated = validateProviderDeclarations({
      tipo_proveedor: "particular",
      ...ALL,
    });
    const rows = buildProviderDeclarationConsentRows("u1", validated, {
      source: "registro",
      ipAddress: "203.0.113.1",
      acceptedAt: "2026-12-01T12:00:00.000Z",
    });
    expect(rows.map((r) => r.document_type)).toEqual([
      "veracidad_normativa",
      "stripe_connect",
      "responsabilidad_fiscal",
    ]);
    expect(rows.every((r) => r.source === "registro")).toBe(true);
    expect(rows.every((r) => r.ip_address === "203.0.113.1")).toBe(true);
    expect(rows.every((r) => r.document_version === LEGAL_DOCS_VERSION)).toBe(
      true,
    );
  });
});
