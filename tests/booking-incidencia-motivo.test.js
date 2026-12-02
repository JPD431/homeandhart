import { describe, expect, it, vi } from "vitest";
import {
  MOTIVO_INCIDENCIA_MAX_LEN,
  normalizeMotivoIncidencia,
  registrarIncidenciaReserva,
} from "@/app/lib/booking-incidencia";
import { isMotivoGrave } from "@/app/lib/report-severity";

describe("normalizeMotivoIncidencia", () => {
  it("rechaza vacío o no string", () => {
    expect(normalizeMotivoIncidencia("").ok).toBe(false);
    expect(normalizeMotivoIncidencia("   ").ok).toBe(false);
    expect(normalizeMotivoIncidencia(null).ok).toBe(false);
    expect(normalizeMotivoIncidencia(undefined).ok).toBe(false);
  });

  it("acepta texto libre recortado", () => {
    const r = normalizeMotivoIncidencia("  Llegó tarde al servicio  ");
    expect(r).toEqual({ ok: true, motivo: "Llegó tarde al servicio" });
  });

  it(`rechaza más de ${MOTIVO_INCIDENCIA_MAX_LEN} caracteres`, () => {
    const long = "x".repeat(MOTIVO_INCIDENCIA_MAX_LEN + 1);
    const r = normalizeMotivoIncidencia(long);
    expect(r.ok).toBe(false);
    expect(r.status).toBe(400);
  });

  it(`acepta exactamente ${MOTIVO_INCIDENCIA_MAX_LEN} caracteres`, () => {
    const exact = "a".repeat(MOTIVO_INCIDENCIA_MAX_LEN);
    expect(normalizeMotivoIncidencia(exact)).toEqual({
      ok: true,
      motivo: exact,
    });
  });
});

describe("gravedad con motivo libre de incidencia", () => {
  it("texto libre no es grave → sin auto-suspensión", () => {
    expect(isMotivoGrave("Llegó tarde y no avisó")).toBe(false);
    expect(isMotivoGrave("El baño no estaba limpio")).toBe(false);
  });

  it("motivos catalogados graves siguen siéndolo (reporte perfil)", () => {
    expect(isMotivoGrave("Riesgo o seguridad del menor")).toBe(true);
  });
});

describe("registrarIncidenciaReserva con motivo libre", () => {
  it("guarda motivo libre, estado pendiente y requiere descripción", async () => {
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null }),
      insert: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { id: "rep-1" }, error: null }),
      update: vi.fn().mockReturnThis(),
    };
    // after update().eq() — no maybeSingle; return { error: null }
    chain.eq.mockImplementation(function () {
      return this;
    });
    const updateEq = vi.fn().mockResolvedValue({ error: null });
    chain.update.mockReturnValue({ eq: updateEq });

    const from = vi.fn((table) => {
      if (table === "reports") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null }),
              }),
            }),
          }),
          insert: (row) => {
            expect(row.motivo).toBe("No avisó del retraso");
            expect(row.estado).toBe("pendiente");
            expect(row.tipo).toBe("servicio");
            return {
              select: () => ({
                single: async () => ({ data: { id: "rep-1" }, error: null }),
              }),
            };
          },
        };
      }
      if (table === "bookings") {
        return {
          update: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      }
      throw new Error(`tabla inesperada: ${table}`);
    });

    const result = await registrarIncidenciaReserva(
      { from },
      {
        booking: {
          id: "b1",
          cliente_id: "c1",
          estado: "completada",
        },
        service: { proveedor_id: "p1" },
        reporterId: "c1",
        reporterRol: "cliente",
        motivo: "No avisó del retraso",
        comentario: "Llegó 40 minutos tarde sin avisar.",
      },
    );

    expect(result.success).toBe(true);
    expect(result.motivoFinal).toBe("No avisó del retraso");
    expect(result.report_id).toBe("rep-1");
    expect(isMotivoGrave(result.motivoFinal)).toBe(false);
  });

  it("falla si falta el motivo aunque haya descripción", async () => {
    const from = vi.fn(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null }),
          }),
        }),
      }),
    }));

    const result = await registrarIncidenciaReserva(
      { from },
      {
        booking: {
          id: "b1",
          cliente_id: "c1",
          estado: "confirmada",
        },
        service: { proveedor_id: "p1" },
        reporterId: "c1",
        reporterRol: "cliente",
        motivo: "",
        comentario: "Detalle del problema",
      },
    );

    expect(result.success).toBeUndefined();
    expect(result.status).toBe(400);
    expect(result.error).toMatch(/motivo/i);
  });
});
