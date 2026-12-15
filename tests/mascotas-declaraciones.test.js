import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LEGAL_DOCS_VERSION } from "@/app/lib/legal-versions";
import { translations } from "@/app/lib/i18n";
import {
  CHECKOUT_CONSENT_TYPES,
  buildCheckoutConsentRows,
  servicesNeedMascotasDeclarations,
  validateCheckoutConsents,
} from "@/app/lib/checkout-consents";

const ROOT = process.cwd();
const MIGRATION = readFileSync(
  join(ROOT, "supabase/migrations/20261215200000_mascotas_checkout_consents.sql"),
  "utf8",
);

describe("migración mascotas checkout consents", () => {
  it("amplía el check sin perder tipos vigentes", () => {
    for (const t of [
      "salud_consentimiento",
      "salud_legitimacion",
      "dni_consentimiento",
      "revision_precio_pago",
      "mascota_microchip_vacunas",
      "mascota_no_peligroso",
    ]) {
      expect(MIGRATION).toContain(`'${t}'`);
    }
  });
});

describe("textos casillas mascotas es/en", () => {
  it("literales exactos en es y traducción fiel en en", () => {
    expect(translations.es.reservar.casillaMascotaMicrochipVacunas).toBe(
      "Declaro que mi mascota está identificada con microchip y registrada, y que tiene al día las vacunas obligatorias, cuando la normativa lo exija para su especie.",
    );
    expect(translations.es.reservar.casillaMascotaNoPeligroso).toBe(
      "Declaro que mi mascota no es un perro potencialmente peligroso. Si lo es, escríbenos a info@homeandheart.es antes de reservar.",
    );
    expect(translations.en.reservar.casillaMascotaMicrochipVacunas).toMatch(
      /microchip/i,
    );
    expect(translations.en.reservar.casillaMascotaMicrochipVacunas).toMatch(
      /vaccines/i,
    );
    expect(translations.en.reservar.casillaMascotaNoPeligroso).toMatch(
      /potentially dangerous dog/i,
    );
    expect(translations.en.reservar.casillaMascotaNoPeligroso).toMatch(
      /info@homeandheart\.es/,
    );
  });
});

describe("validación y persistencia casillas mascotas", () => {
  const base = {
    revision_precio_pago: true,
    intermediacion_inmediata: true,
  };

  it("sin mascotas no se exigen ni se persisten", () => {
    expect(servicesNeedMascotasDeclarations([{ vertical: "ninos" }])).toBe(
      false,
    );
    const validated = validateCheckoutConsents(base, {
      requireMascotas: false,
    });
    expect(validated.ok).toBe(true);
    const rows = buildCheckoutConsentRows("u1", validated.consents, {
      requireMascotas: false,
      bookingIds: ["b1"],
      acceptedAt: "2026-12-15T00:00:00.000Z",
      ipAddress: "9.9.9.9",
    });
    expect(
      rows.map((r) => r.document_type),
    ).not.toContain("mascota_microchip_vacunas");
    expect(rows.map((r) => r.document_type)).not.toContain(
      "mascota_no_peligroso",
    );
  });

  it("con mascotas exige ambas; 400 lógico si falta una; se persisten", () => {
    expect(
      servicesNeedMascotasDeclarations([
        { vertical: "alojamiento" },
        { vertical: "mascotas" },
      ]),
    ).toBe(true);

    const missingOne = validateCheckoutConsents(
      { ...base, mascota_microchip_vacunas: true },
      { requireMascotas: true },
    );
    expect(missingOne.ok).toBe(false);
    expect(missingOne.missing).toEqual(["mascota_no_peligroso"]);

    const ok = validateCheckoutConsents(
      {
        ...base,
        mascota_microchip_vacunas: true,
        mascota_no_peligroso: true,
      },
      { requireMascotas: true },
    );
    expect(ok.ok).toBe(true);

    const rows = buildCheckoutConsentRows("u1", ok.consents, {
      requireMascotas: true,
      bookingIds: ["b-mascota", "b-alo"],
      acceptedAt: "2026-12-15T00:00:00.000Z",
      ipAddress: "8.8.8.8",
    });
    const types = rows.map((r) => r.document_type);
    expect(types).toContain(CHECKOUT_CONSENT_TYPES.mascotaMicrochipVacunas);
    expect(types).toContain(CHECKOUT_CONSENT_TYPES.mascotaNoPeligroso);
    // Una sola vez por booking (no duplicadas por vertical en UI; sí por booking_id)
    expect(
      rows.filter(
        (r) =>
          r.document_type === "mascota_microchip_vacunas" &&
          r.booking_id === "b-mascota",
      ),
    ).toHaveLength(1);
    expect(rows.every((r) => r.document_version === LEGAL_DOCS_VERSION)).toBe(
      true,
    );
    expect(rows.every((r) => r.ip_address === "8.8.8.8")).toBe(true);
  });
});

describe("wiring complete + UI", () => {
  it("complete y persist pasan requireMascotas", () => {
    const complete = readFileSync(
      join(ROOT, "app/api/bookings/complete/route.js"),
      "utf8",
    );
    expect(complete).toContain("requireMascotas");

    const persist = readFileSync(
      join(ROOT, "app/lib/persist-checkout-consents-or-abort.js"),
      "utf8",
    );
    expect(persist).toContain("requireMascotas");

    const lib = readFileSync(join(ROOT, "app/lib/checkout-consents.js"), "utf8");
    expect(lib).toContain("mascota_microchip_vacunas");
    expect(lib).toContain("mascota_no_peligroso");
  });
});
