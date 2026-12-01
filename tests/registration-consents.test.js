import { describe, expect, it } from "vitest";
import {
  LEGAL_DOCS_VERSION,
  PRIVACY_VERSION,
  TERMS_VERSION,
} from "@/app/lib/legal-versions";
import {
  buildRegistrationConsentRows,
  buildSignupConsentMetadata,
  normalizeRegistrationConsents,
  validateRequiredRegistrationConsents,
} from "@/app/lib/registration-consents";

const ALL_REQUIRED = {
  mayor_edad: true,
  terminos_cancelaciones: true,
  privacidad: true,
  intermediacion: true,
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
    });
  });
});
