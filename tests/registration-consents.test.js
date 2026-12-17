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
  messageForMissingRegistrationConsents,
  normalizeRegistrationConsents,
  validateRequiredRegistrationConsents,
} from "@/app/lib/registration-consents";
import { translations } from "@/app/lib/i18n";

const ALL_UI = {
  mayorEdad: true,
  condiciones: true,
  privacidad: true,
  intermediacion: true,
};

const ALL_REQUIRED = {
  mayor_edad: true,
  terminos_cancelaciones: true,
  privacidad: true,
  intermediacion: true,
};

describe("buildConsentsFromUiCheckboxes (4 casillas → metadatos)", () => {
  it("cada casilla de UI mapea a su flag (sin expandir)", () => {
    const consents = buildConsentsFromUiCheckboxes({
      ...ALL_UI,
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

  it("falta una casilla → no válido y dice cuál (es/en)", () => {
    for (const [uiKey, missingKey] of [
      ["mayorEdad", "mayor_edad"],
      ["condiciones", "terminos_cancelaciones"],
      ["privacidad", "privacidad"],
      ["intermediacion", "intermediacion"],
    ]) {
      const ui = { ...ALL_UI, [uiKey]: false };
      const consents = buildConsentsFromUiCheckboxes(ui);
      const es = validateRequiredRegistrationConsents(consents, { lang: "es" });
      expect(es.ok).toBe(false);
      expect(es.missing).toEqual([missingKey]);
      expect(es.error).toBe(
        messageForMissingRegistrationConsents([missingKey], "es"),
      );
      expect(es.error.length).toBeGreaterThan(10);

      const en = validateRequiredRegistrationConsents(consents, { lang: "en" });
      expect(en.ok).toBe(false);
      expect(en.missing).toEqual([missingKey]);
      expect(en.error).toBe(
        messageForMissingRegistrationConsents([missingKey], "en"),
      );
    }
  });

  it("las 4 → válido; metadatos y marketing opcionales", () => {
    const consents = buildConsentsFromUiCheckboxes({
      ...ALL_UI,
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

  it("user_consents genera las filas esperadas", () => {
    const rows = buildRegistrationConsentRows(
      "user-1",
      buildConsentsFromUiCheckboxes({
        ...ALL_UI,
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
    expect(rows.every((r) => r.user_id === "user-1")).toBe(true);
    expect(rows.every((r) => r.document_version === LEGAL_DOCS_VERSION)).toBe(
      true,
    );
  });

  it("compat: condicionesUso antigua sigue expandiendo a 3 flags", () => {
    const consents = buildConsentsFromUiCheckboxes({
      condicionesUso: true,
      privacidad: true,
    });
    expect(consents.mayor_edad).toBe(true);
    expect(consents.terminos_cancelaciones).toBe(true);
    expect(consents.intermediacion).toBe(true);
    expect(consents.privacidad).toBe(true);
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
      expect(result.error).toBe(
        messageForMissingRegistrationConsents([key], "es"),
      );
    }
  });

  it("falla con objeto vacío (mensaje de varias)", () => {
    const result = validateRequiredRegistrationConsents({});
    expect(result.ok).toBe(false);
    expect(result.missing).toEqual([
      "mayor_edad",
      "terminos_cancelaciones",
      "privacidad",
      "intermediacion",
    ]);
    expect(result.error).toMatch(/casillas obligatorias/i);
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

describe("UI wiring 4 casillas", () => {
  it("registro usa RegistrationConsentsFields y no publicidad", () => {
    const src = readFileSync(
      join(process.cwd(), "app/[lang]/registro/page.js"),
      "utf8",
    );
    expect(src).toMatch(/RegistrationConsentsFields/);
    expect(src).toMatch(/buildConsentsFromUiCheckboxes/);
    expect(src).toMatch(/autorizacionPublicidad:\s*false/);
    expect(src).not.toMatch(/setAutorizacionPublicidad/);
    expect(src).toMatch(/mayorEdad/);
    expect(src).toMatch(/intermediacion/);
    expect(src).not.toMatch(/condicionesUso/);
    expect(src).not.toMatch(/consentAutorizacionPublicidad/);
  });

  it("LegalConsentGate reacepta Condiciones/cancelaciones y Privacidad", () => {
    const src = readFileSync(
      join(process.cwd(), "app/components/LegalConsentGate.js"),
      "utf8",
    );
    expect(src).toMatch(/RegistrationConsentsFields/);
    expect(src).toMatch(/mode="reaceptacion"/);
    expect(src).toMatch(/mayorEdad:\s*true/);
    expect(src).toMatch(/intermediacion:\s*true/);
    expect(src).toMatch(/reaceptacion/);
    expect(src).not.toMatch(/condicionesUso/);
  });

  it("i18n ES/EN tienen textos exactos de las 4 casillas + marketing", () => {
    expect(translations.es.registro.consentMayorEdad).toBe(
      "Declaro que soy mayor de 18 años.",
    );
    expect(translations.es.registro.consentCondicionesA).toMatch(
      /He leído y acepto/,
    );
    expect(translations.es.registro.consentCondicionesLinkTerminos).toBe(
      "Condiciones generales de uso",
    );
    expect(translations.es.registro.consentCondicionesLinkCancelaciones).toBe(
      "Política de cancelaciones, reembolsos e incidencias",
    );
    expect(translations.es.registro.consentPrivacidadA).toMatch(/He leído la/);
    expect(translations.es.registro.consentIntermediacion).toMatch(
      /plataforma intermediaria/,
    );
    expect(translations.es.registro.consentMarketingEmail).toMatch(/novedades/);

    expect(translations.en.registro.consentMayorEdad).toMatch(/18/);
    expect(translations.en.registro.consentCondicionesA).toMatch(
      /have read and accept/i,
    );
    expect(translations.en.registro.consentIntermediacion).toMatch(
      /intermediary platform/i,
    );

    expect(translations.es.registro.consentCondicionesUsoA).toBeUndefined();
    expect(translations.en.registro.consentCondicionesUsoA).toBeUndefined();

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
