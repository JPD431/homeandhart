import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  LEGAL_DOCS_VERSION,
  PRIVACY_VERSION,
  TERMS_VERSION,
} from "@/app/lib/legal-versions";
import {
  buildConsentsFromUiCheckboxes,
  buildRegistrationConsentRows,
  buildSignupConsentMetadata,
  normalizeRegistrationConsents,
  validateRequiredRegistrationConsents,
} from "@/app/lib/registration-consents";
import { translations } from "@/app/lib/i18n";

const ALL_REQUIRED = {
  mayor_edad: true,
  terminos_cancelaciones: true,
  privacidad: true,
  intermediacion: true,
};

describe("buildConsentsFromUiCheckboxes (3 casillas → metadatos)", () => {
  it("casilla (a) enciende los 4 flags internos de condiciones", () => {
    const consents = buildConsentsFromUiCheckboxes({
      condicionesUso: true,
      privacidad: true,
      marketingEmail: false,
    });
    expect(consents).toEqual({
      mayor_edad: true,
      terminos_cancelaciones: true,
      intermediacion: true,
      privacidad: true,
      marketing_email: false,
      autorizacion_publicidad: false,
    });
  });

  it("sin casilla obligatoria (a) o (b) no valida", () => {
    expect(
      validateRequiredRegistrationConsents(
        buildConsentsFromUiCheckboxes({
          condicionesUso: false,
          privacidad: true,
        }),
      ).ok,
    ).toBe(false);
    expect(
      validateRequiredRegistrationConsents(
        buildConsentsFromUiCheckboxes({
          condicionesUso: true,
          privacidad: false,
        }),
      ).ok,
    ).toBe(false);
  });

  it("con (a)+(b) sí valida y metadatos incluyen 4 + privacidad + marketing", () => {
    const consents = buildConsentsFromUiCheckboxes({
      condicionesUso: true,
      privacidad: true,
      marketingEmail: true,
    });
    expect(validateRequiredRegistrationConsents(consents).ok).toBe(true);

    const meta = buildSignupConsentMetadata(consents, "203.0.113.10");
    expect(meta.acepto_mayor_edad).toBe(true);
    expect(meta.acepto_terminos).toBe(true);
    expect(meta.acepto_cancelaciones).toBe(true);
    expect(meta.acepto_intermediacion).toBe(true);
    expect(meta.acepto_privacidad).toBe(true);
    expect(meta.acepto_marketing_email).toBe(true);
    expect(meta.acepto_autorizacion_publicidad).toBe(false);
    expect(meta.consent_ip).toBe("203.0.113.10");
  });

  it("filas user_consents: una por documento (sin publicidad si false)", () => {
    const rows = buildRegistrationConsentRows(
      "user-1",
      buildConsentsFromUiCheckboxes({
        condicionesUso: true,
        privacidad: true,
        marketingEmail: true,
      }),
      {
        source: "registro",
        ipAddress: "198.51.100.7",
        acceptedAt: "2026-12-01T12:00:00.000Z",
      },
    );
    expect(rows.map((r) => r.document_type)).toEqual([
      "mayor_edad",
      "terminos",
      "cancelaciones",
      "privacidad",
      "intermediacion",
      "marketing_email",
    ]);
  });
});

describe("validateRequiredRegistrationConsents", () => {
  it("falla si falta cualquier flag interno obligatorio", () => {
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
      expect(result.error).toMatch(/condiciones de uso y privacidad/i);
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
});

describe("buildSignupConsentMetadata / rows", () => {
  it("inyecta consent_ip del servidor y no inventa IP si falta", () => {
    const withIp = buildSignupConsentMetadata(ALL_REQUIRED, "203.0.113.10");
    expect(withIp.consent_ip).toBe("203.0.113.10");
    expect(withIp.acepto_terminos).toBe(true);
    expect(withIp.terminos_version).toBe(TERMS_VERSION);
    expect(withIp.privacidad_version).toBe(PRIVACY_VERSION);
    expect(withIp.legal_docs_version).toBe(LEGAL_DOCS_VERSION);

    const withoutIp = buildSignupConsentMetadata(ALL_REQUIRED, null);
    expect(withoutIp.consent_ip).toBeNull();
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

describe("UI wiring 3 casillas", () => {
  it("registro usa RegistrationConsentsFields y no publicidad", () => {
    const src = readFileSync(
      join(process.cwd(), "app/[lang]/registro/page.js"),
      "utf8",
    );
    expect(src).toMatch(/RegistrationConsentsFields/);
    expect(src).toMatch(/buildConsentsFromUiCheckboxes/);
    expect(src).toMatch(/autorizacionPublicidad:\s*false/);
    expect(src).not.toMatch(/setAutorizacionPublicidad/);
    expect(src).not.toMatch(/consentMayorEdad/);
    expect(src).not.toMatch(/consentAutorizacionPublicidad/);
  });

  it("LegalConsentGate usa el mismo patrón de 3 casillas", () => {
    const src = readFileSync(
      join(process.cwd(), "app/components/LegalConsentGate.js"),
      "utf8",
    );
    expect(src).toMatch(/RegistrationConsentsFields/);
    expect(src).toMatch(/mayor_edad/);
    expect(src).toMatch(/intermediacion/);
    expect(src).toMatch(/reaceptacion/);
  });

  it("i18n ES/EN tienen textos de las 3 casillas", () => {
    expect(translations.es.registro.consentCondicionesUsoA).toMatch(
      /mayor de 18/,
    );
    expect(translations.es.registro.consentCondicionesUsoC).toMatch(
      /intermediaria/,
    );
    expect(translations.es.registro.consentMarketingEmail).toMatch(/novedades/);
    expect(translations.en.registro.consentCondicionesUsoA).toMatch(/18/);
    expect(
      translations.es.providerDeclarations.consentAutorizacionPublicidad,
    ).toMatch(/fotos y textos/);
  });

  it("pantalla Revisa tu email enlaza a login sin revelar si el email existe", () => {
    expect(translations.es.registro.verificacionYaTienesCuenta).toMatch(
      /Si ya tienes cuenta con este email/i,
    );
    expect(translations.es.registro.verificacionIniciaSesion).toMatch(
      /inicia sesión/i,
    );
    expect(translations.en.registro.verificacionYaTienesCuenta).toMatch(
      /already have an account with this email/i,
    );
    expect(translations.en.registro.verificacionIniciaSesion).toMatch(
      /sign in/i,
    );
    const src = readFileSync(
      join(process.cwd(), "app/[lang]/registro/page.js"),
      "utf8",
    );
    expect(src).toMatch(/verificacionYaTienesCuenta/);
    expect(src).toMatch(/href=["']\/login["']/);
  });

  it("ProviderDeclarationsForm ofrece publicidad opcional", () => {
    const src = readFileSync(
      join(process.cwd(), "app/components/ProviderDeclarationsForm.js"),
      "utf8",
    );
    expect(src).toMatch(/autorizacion_publicidad/);
    expect(src).toMatch(/consentAutorizacionPublicidad/);
  });
});
