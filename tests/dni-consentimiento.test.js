import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DECLARACION_CONSENT_TYPES } from "@/app/lib/declaracion-consents";

const MIGRATION = readFileSync(
  join(
    process.cwd(),
    "supabase/migrations/20261215140000_dni_consentimiento_user_consents.sql",
  ),
  "utf8",
);

describe("dni_consentimiento", () => {
  it("migración añade dni_consentimiento al CHECK", () => {
    expect(MIGRATION).toMatch(/'dni_consentimiento'/);
    expect(MIGRATION).toMatch(/user_consents_document_type_check/);
  });

  it("helper declara el tipo dni", () => {
    expect(DECLARACION_CONSENT_TYPES.dni).toBe("dni_consentimiento");
  });
});
