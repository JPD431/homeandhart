import { describe, expect, it } from "vitest";
import {
  MOTIVOS_REPORTE_PERFIL,
  normalizeMotivoReportePerfil,
} from "@/app/lib/report-severity";

describe("normalizeMotivoReportePerfil", () => {
  it("rechaza vacío o no string", () => {
    expect(normalizeMotivoReportePerfil("").ok).toBe(false);
    expect(normalizeMotivoReportePerfil("   ").ok).toBe(false);
    expect(normalizeMotivoReportePerfil(null).ok).toBe(false);
    expect(normalizeMotivoReportePerfil(undefined).ok).toBe(false);
    expect(normalizeMotivoReportePerfil("").error).toMatch(/motivo/i);
  });

  it("rechaza motivos fuera del catálogo", () => {
    const r = normalizeMotivoReportePerfil("Llegó tarde");
    expect(r.ok).toBe(false);
    expect(r.error).toBe("Motivo no válido");
  });

  it("acepta motivos del catálogo de perfil", () => {
    for (const motivo of MOTIVOS_REPORTE_PERFIL) {
      expect(normalizeMotivoReportePerfil(motivo)).toEqual({
        ok: true,
        motivo,
      });
    }
  });
});
