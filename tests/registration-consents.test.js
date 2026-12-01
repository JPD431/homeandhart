import { describe, expect, it } from "vitest";
import {
  LEGAL_DOCS_VERSION,
  PRIVACY_VERSION,
  TERMS_VERSION,
} from "@/app/lib/legal-versions";
import { isValidSpanishNifCif, normalizeNifCif } from "@/app/lib/nif-cif";
import {
  buildRegistrationConsentRows,
  buildSignupConsentMetadata,
  normalizeRegistrationConsents,
  validateProviderRegistration,
  validateRequiredRegistrationConsents,
} from "@/app/lib/registration-consents";

const ALL_REQUIRED = {
  mayor_edad: true,
  terminos_cancelaciones: true,
  privacidad: true,
  intermediacion: true,
};

const PROVIDER_REQUIRED = {
  veracidad_normativa: true,
  stripe_connect: true,
  responsabilidad_fiscal: true,
};

describe("validateRequiredRegistrationConsents", () => {
  it("falla si falta cualquier casilla obligatoria", () => {
    for (const key of [
      "mayor_edad",
      "terminos_cancelaciones",
      "privacidad",
      "intermediacion",
    ]) {
      const consents = { ...ALL_REQUIRED, [key]: false };
      const result = validateRequiredRegistrationConsents(consents);
      expect(result.ok).toBe(false);
      expect(result.missing).toContain(key);
      expect(result.error).toMatch(/obligatorias/i);
    }
  });

  it("falla con objeto vacío", () => {
    const result = validateRequiredRegistrationConsents({});
    expect(result.ok).toBe(false);
    expect(result.missing).toEqual([
      "mayor_edad",
      "terminos_cancelaciones",
      "privacidad",
      "intermediacion",
    ]);
  });

  it("pasa con las 4 obligatorias aunque las opcionales estén en false", () => {
    const result = validateRequiredRegistrationConsents({
      ...ALL_REQUIRED,
      marketing_email: false,
      autorizacion_publicidad: false,
    });
    expect(result).toEqual({ ok: true });
  });

  it("las opcionales no bloquean el registro", () => {
    expect(
      validateRequiredRegistrationConsents({
        ...ALL_REQUIRED,
        marketing_email: true,
        autorizacion_publicidad: true,
      }).ok,
    ).toBe(true);
    expect(
      validateRequiredRegistrationConsents({
        ...ALL_REQUIRED,
        marketing_email: false,
        autorizacion_publicidad: false,
      }).ok,
    ).toBe(true);
  });
});

describe("validateProviderRegistration", () => {
  it("cliente no necesita tipo ni casillas de proveedor", () => {
    expect(validateProviderRegistration({ role: "cliente" })).toEqual({
      ok: true,
      tipo_proveedor: null,
      nif_cif: null,
    });
  });

  it("proveedor falla sin tipo o sin casillas", () => {
    const noType = validateProviderRegistration({
      role: "proveedor",
      ...PROVIDER_REQUIRED,
    });
    expect(noType.ok).toBe(false);
    expect(noType.missing).toContain("tipo_proveedor");

    const noBoxes = validateProviderRegistration({
      role: "proveedor",
      tipo_proveedor: "particular",
    });
    expect(noBoxes.ok).toBe(false);
    expect(noBoxes.missing).toEqual([
      "veracidad_normativa",
      "stripe_connect",
      "responsabilidad_fiscal",
    ]);
  });

  it("particular no exige NIF", () => {
    const result = validateProviderRegistration({
      role: "proveedor",
      tipo_proveedor: "particular",
      ...PROVIDER_REQUIRED,
    });
    expect(result).toEqual({
      ok: true,
      tipo_proveedor: "particular",
      nif_cif: null,
    });
  });

  it("profesional exige NIF/CIF válido", () => {
    const missing = validateProviderRegistration({
      role: "proveedor",
      tipo_proveedor: "profesional",
      ...PROVIDER_REQUIRED,
    });
    expect(missing.ok).toBe(false);
    expect(missing.missing).toContain("nif_cif");

    const invalid = validateProviderRegistration({
      role: "proveedor",
      tipo_proveedor: "profesional",
      nif_cif: "1234",
      ...PROVIDER_REQUIRED,
    });
    expect(invalid.ok).toBe(false);
    expect(invalid.error).toMatch(/NIF\/CIF/i);

    const ok = validateProviderRegistration({
      role: "proveedor",
      tipo_proveedor: "profesional",
      nif_cif: "12345678Z",
      ...PROVIDER_REQUIRED,
    });
    expect(ok).toEqual({
      ok: true,
      tipo_proveedor: "profesional",
      nif_cif: "12345678Z",
    });
  });
});

describe("isValidSpanishNifCif", () => {
  it("acepta NIF y CIF válidos y rechaza basura", () => {
    expect(isValidSpanishNifCif("12345678Z")).toBe(true);
    expect(isValidSpanishNifCif("12345678-z")).toBe(true);
    expect(isValidSpanishNifCif("B12345674")).toBe(true);
    expect(isValidSpanishNifCif("12345678A")).toBe(false);
    expect(isValidSpanishNifCif("")).toBe(false);
    expect(normalizeNifCif(" b-12345674 ")).toBe("B12345674");
  });
});

describe("buildSignupConsentMetadata / rows", () => {
  it("inyecta consent_ip del servidor y no inventa IP si falta", () => {
    const withIp = buildSignupConsentMetadata(ALL_REQUIRED, "203.0.113.10");
    expect(withIp.consent_ip).toBe("203.0.113.10");
    expect(withIp.acepto_terminos).toBe(true);
    expect(withIp.acepto_cancelaciones).toBe(true);
    expect(withIp.terminos_version).toBe(TERMS_VERSION);
    expect(withIp.privacidad_version).toBe(PRIVACY_VERSION);
    expect(withIp.legal_docs_version).toBe(LEGAL_DOCS_VERSION);

    const withoutIp = buildSignupConsentMetadata(ALL_REQUIRED, null);
    expect(withoutIp.consent_ip).toBeNull();
  });

  it("crea una fila por casilla marcada (obligatorias + opcionales)", () => {
    const rows = buildRegistrationConsentRows(
      "user-1",
      {
        ...ALL_REQUIRED,
        marketing_email: true,
        autorizacion_publicidad: false,
      },
      { source: "registro", ipAddress: "198.51.100.7", acceptedAt: "2026-12-01T12:00:00.000Z" },
    );

    const types = rows.map((r) => r.document_type);
    expect(types).toEqual([
      "mayor_edad",
      "terminos",
      "cancelaciones",
      "privacidad",
      "intermediacion",
      "marketing_email",
    ]);
    expect(rows.every((r) => r.ip_address === "198.51.100.7")).toBe(true);
    expect(rows.every((r) => r.user_id === "user-1")).toBe(true);
    expect(rows.every((r) => r.document_version === LEGAL_DOCS_VERSION)).toBe(
      true,
    );
  });

  it("incluye casillas de proveedor y metadata tipo/NIF", () => {
    const meta = buildSignupConsentMetadata(
      { ...ALL_REQUIRED, ...PROVIDER_REQUIRED },
      "203.0.113.9",
      {
        role: "proveedor",
        tipo_proveedor: "profesional",
        nif_cif: "12345678Z",
      },
    );
    expect(meta.acepto_veracidad_normativa).toBe(true);
    expect(meta.acepto_stripe_connect).toBe(true);
    expect(meta.acepto_responsabilidad_fiscal).toBe(true);
    expect(meta.tipo_proveedor).toBe("profesional");
    expect(meta.nif_cif).toBe("12345678Z");

    const rows = buildRegistrationConsentRows(
      "user-2",
      { ...ALL_REQUIRED, ...PROVIDER_REQUIRED },
      { role: "proveedor", ipAddress: "203.0.113.9" },
    );
    expect(rows.map((r) => r.document_type)).toEqual(
      expect.arrayContaining([
        "veracidad_normativa",
        "stripe_connect",
        "responsabilidad_fiscal",
      ]),
    );
  });

  it("normalize convierte strings 'true'", () => {
    expect(
      normalizeRegistrationConsents({
        mayor_edad: "true",
        terminos_cancelaciones: "true",
        privacidad: "true",
        intermediacion: "true",
        marketing_email: "false",
      }),
    ).toEqual({
      mayor_edad: true,
      terminos_cancelaciones: true,
      privacidad: true,
      intermediacion: true,
      marketing_email: false,
      autorizacion_publicidad: false,
      veracidad_normativa: false,
      stripe_connect: false,
      responsabilidad_fiscal: false,
    });
  });
});
