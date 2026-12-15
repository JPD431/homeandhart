import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { translations } from "@/app/lib/i18n";

const OLD_SNIPPETS = [
  "Declaro que la información que facilito es veraz y que cumplo la normativa aplicable a mi actividad",
  "Entiendo que, para recibir pagos, tendré que completar la verificación de Stripe y aceptar sus condiciones.",
  "Entiendo que soy responsable de declarar los ingresos que obtenga a través de Home & Heart.",
  "Declaro que soy propietario/a del alojamiento o cuento con autorización para ofrecerlo",
  "requisitos legales para cuidar de menores",
  "requisitos legales para cuidar animales",
  "Tipo de proveedor",
  "Profesional (autónomo o empresa)",
  "I declare that the information I provide is true and that I comply with the rules applicable to my activity",
  "I understand that, to receive payments, I will need to complete Stripe verification and accept its terms.",
  "I understand that I am responsible for declaring the income I earn through Home & Heart.",
  "I declare that I own the accommodation or am authorised to offer it",
  "legal requirements to care for minors",
  "legal requirements to care for animals",
  "Provider type",
  "Professional (self-employed or company)",
];

const NEW_ES = {
  consentVeracidadNormativa:
    "Declaro que la información y los documentos que aporto son veraces y que prestaré mis servicios de forma independiente, sin relación laboral con Home & Heart.",
  consentResponsabilidadFiscal:
    "Me comprometo a cumplir la normativa aplicable a mis servicios, incluidas mis obligaciones fiscales, y a facilitar a Home & Heart los datos que la ley le obligue a comunicar a las autoridades tributarias.",
  consentStripeConnectA: "Acepto las ",
  consentStripeConnectLink: "condiciones de Stripe para cuentas conectadas",
  consentStripeConnectB: ".",
  avisoStripeVerificacion:
    "Para recibir pagos tendrás que completar la verificación de Stripe.",
  consentDerechoAlojamiento:
    "Declaro que tengo derecho a ofrecer este alojamiento, que cumple la normativa aplicable y que el número de registro que indico es válido.",
  consentRequisitosLegales:
    "Declaro que cumplo los requisitos legales para prestar el servicio que ofrezco y que comunicaré a Home & Heart cualquier cambio que les afecte.",
  tipoProveedorTitulo: "Ofrezco mis servicios como:",
  tipoParticular: "Particular",
  tipoProfesional: "Profesional (empresa o autónomo)",
};

const NEW_EN = {
  consentVeracidadNormativa:
    "I declare that the information and documents I provide are truthful and that I will provide my services independently, without an employment relationship with Home & Heart.",
  consentResponsabilidadFiscal:
    "I undertake to comply with the rules applicable to my services, including my tax obligations, and to provide Home & Heart with the data that the law requires it to report to the tax authorities.",
  consentStripeConnectA: "I accept the ",
  consentStripeConnectLink: "Stripe Connected Account Agreement",
  consentStripeConnectB: ".",
  avisoStripeVerificacion:
    "To receive payments you will need to complete Stripe verification.",
  consentDerechoAlojamiento:
    "I declare that I have the right to offer this accommodation, that it complies with applicable regulations and that the registration number I provide is valid.",
  consentRequisitosLegales:
    "I declare that I meet the legal requirements to provide the service I offer and that I will notify Home & Heart of any change that affects them.",
  tipoProveedorTitulo: "I offer my services as:",
  tipoParticular: "Individual",
  tipoProfesional: "Professional (company or self-employed)",
};

const FILES_TO_SCAN = [
  "app/lib/i18n.js",
  "app/components/ProviderDeclarationsForm.js",
  "tests/provider-declarations-form.test.js",
];

describe("textos declaraciones proveedor (doc 6)", () => {
  it("i18n es/en tienen los literales nuevos", () => {
    const es = translations.es.providerDeclarations;
    const en = translations.en.providerDeclarations;

    expect(es.consentVeracidadNormativa).toBe(NEW_ES.consentVeracidadNormativa);
    expect(es.consentResponsabilidadFiscal).toBe(
      NEW_ES.consentResponsabilidadFiscal,
    );
    expect(es.consentStripeConnectA).toBe(NEW_ES.consentStripeConnectA);
    expect(es.consentStripeConnectLink).toBe(NEW_ES.consentStripeConnectLink);
    expect(es.consentStripeConnectB).toBe(NEW_ES.consentStripeConnectB);
    expect(es.avisoStripeVerificacion).toBe(NEW_ES.avisoStripeVerificacion);
    expect(es.consentDerechoAlojamiento).toBe(NEW_ES.consentDerechoAlojamiento);
    expect(es.consentRequisitosLegalesNinos).toBe(
      NEW_ES.consentRequisitosLegales,
    );
    expect(es.consentRequisitosLegalesMascotas).toBe(
      NEW_ES.consentRequisitosLegales,
    );
    expect(es.tipoProveedorTitulo).toBe(NEW_ES.tipoProveedorTitulo);
    expect(es.tipoParticular).toBe(NEW_ES.tipoParticular);
    expect(es.tipoProfesional).toBe(NEW_ES.tipoProfesional);

    expect(en.consentVeracidadNormativa).toBe(NEW_EN.consentVeracidadNormativa);
    expect(en.consentResponsabilidadFiscal).toBe(
      NEW_EN.consentResponsabilidadFiscal,
    );
    expect(en.consentStripeConnectA).toBe(NEW_EN.consentStripeConnectA);
    expect(en.consentStripeConnectLink).toBe(NEW_EN.consentStripeConnectLink);
    expect(en.consentStripeConnectB).toBe(NEW_EN.consentStripeConnectB);
    expect(en.avisoStripeVerificacion).toBe(NEW_EN.avisoStripeVerificacion);
    expect(en.consentDerechoAlojamiento).toBe(NEW_EN.consentDerechoAlojamiento);
    expect(en.consentRequisitosLegalesNinos).toBe(
      NEW_EN.consentRequisitosLegales,
    );
    expect(en.consentRequisitosLegalesMascotas).toBe(
      NEW_EN.consentRequisitosLegales,
    );
    expect(en.tipoProveedorTitulo).toBe(NEW_EN.tipoProveedorTitulo);
    expect(en.tipoParticular).toBe(NEW_EN.tipoParticular);
    expect(en.tipoProfesional).toBe(NEW_EN.tipoProfesional);

    // Clave antigua monolítica eliminada
    expect(es.consentStripeConnect).toBeUndefined();
    expect(en.consentStripeConnect).toBeUndefined();
  });

  it("no quedan textos antiguos en i18n, formulario ni tests del formulario", () => {
    const root = process.cwd();
    for (const rel of FILES_TO_SCAN) {
      const content = readFileSync(join(root, rel), "utf8");
      for (const snippet of OLD_SNIPPETS) {
        // "Tipo de proveedor" / "Provider type" siguen en reservar (etiqueta de badge), no en este flujo
        if (
          (snippet === "Tipo de proveedor" || snippet === "Provider type") &&
          rel === "app/lib/i18n.js"
        ) {
          const pd = content.match(
            /providerDeclarations:\s*\{[\s\S]*?\n    \},/,
          );
          expect(pd?.[0] || "").not.toContain(snippet);
          continue;
        }
        expect(content, `${rel} aún contiene: ${snippet}`).not.toContain(
          snippet,
        );
      }
    }
  });

  it("formulario enlaza al acuerdo Connect de Stripe (es/en) con estilo de registro", () => {
    const form = readFileSync(
      join(process.cwd(), "app/components/ProviderDeclarationsForm.js"),
      "utf8",
    );
    expect(form).toContain("https://stripe.com/es/legal/connect-account");
    expect(form).toContain("https://stripe.com/legal/connect-account");
    expect(form).toContain('target="_blank"');
    expect(form).toContain('color: PRIMARY, textDecoration: "underline"');
    expect(form).toContain("avisoStripeVerificacion");
  });
});
