import { describe, expect, it } from "vitest";
import {
  MASCOTAS_APROBACION_DOC_IDS,
  NINOS_APROBACION_DOC_IDS,
  getApplicableDocuments,
  getMascotasDocumentacionStatus,
  getNinosDocumentacionStatus,
  validateSexualesEmitidoAt,
} from "@/app/lib/provider-documents";

describe("validateSexualesEmitidoAt", () => {
  const today = new Date(Date.UTC(2026, 11, 13)); // 2026-12-13

  it("rechaza vacío, futuro y >1 año", () => {
    expect(validateSexualesEmitidoAt("", { today }).ok).toBe(false);
    expect(validateSexualesEmitidoAt("2026-12-14", { today }).ok).toBe(false);
    expect(validateSexualesEmitidoAt("2025-12-12", { today }).ok).toBe(false);
  });

  it("acepta hoy y hace exactamente 1 año", () => {
    expect(validateSexualesEmitidoAt("2026-12-13", { today })).toEqual({
      ok: true,
      date: "2026-12-13",
    });
    expect(validateSexualesEmitidoAt("2025-12-13", { today })).toEqual({
      ok: true,
      date: "2025-12-13",
    });
  });
});

describe("requisitos por vertical sin antecedentes penales", () => {
  it("mascotas solo DNI; niñeras DNI + delitos sexuales", () => {
    expect(MASCOTAS_APROBACION_DOC_IDS).toEqual(["dni_nie"]);
    expect(NINOS_APROBACION_DOC_IDS).toEqual([
      "dni_nie",
      "certificado_delitos_sexuales",
    ]);

    const mascotasIds = getApplicableDocuments(["mascotas"]).map((d) => d.id);
    expect(mascotasIds).toContain("dni_nie");
    expect(mascotasIds).not.toContain("certificado_antecedentes");
    expect(mascotasIds).not.toContain("certificado_delitos_sexuales");

    const ninosIds = getApplicableDocuments(["ninos"]).map((d) => d.id);
    expect(ninosIds).toContain("dni_nie");
    expect(ninosIds).toContain("certificado_delitos_sexuales");
    expect(ninosIds).not.toContain("certificado_antecedentes");
  });

  it("getMascotasDocumentacionStatus solo mira DNI", () => {
    expect(
      getMascotasDocumentacionStatus({ doc_dni_url: "u/dni.pdf" }).allUploaded,
    ).toBe(true);
    expect(getMascotasDocumentacionStatus({}).missingLabels).toEqual([
      "DNI / NIE / Pasaporte",
    ]);
  });

  it("getNinosDocumentacionStatus exige URL + fecha de emisión válida", () => {
    const today = new Date();
    const emitido = today.toISOString().slice(0, 10);
    const incomplete = getNinosDocumentacionStatus({
      doc_dni_url: "u/dni.pdf",
      doc_antecedentes_sexuales_url: "u/sex.pdf",
    });
    expect(incomplete.allUploaded).toBe(false);
    expect(incomplete.hasSexualesEmitidoAt).toBe(false);

    const ok = getNinosDocumentacionStatus({
      doc_dni_url: "u/dni.pdf",
      doc_antecedentes_sexuales_url: "u/sex.pdf",
      doc_antecedentes_sexuales_emitido_at: emitido,
    });
    expect(ok.allUploaded).toBe(true);
    expect(ok.hasSexualesEmitidoAt).toBe(true);
    expect(ok.sexualesEmitidoAt).toBe(emitido);
  });
});
