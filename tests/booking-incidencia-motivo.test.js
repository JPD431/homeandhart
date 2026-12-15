import { describe, expect, it, vi } from "vitest";
import {
  MOTIVO_INCIDENCIA_MAX_LEN,
  PLAZO_INCIDENCIA_MSG_EN,
  PLAZO_INCIDENCIA_MSG_ES,
  normalizeMotivoIncidencia,
  registrarIncidenciaReserva,
} from "@/app/lib/booking-incidencia";
import { isMotivoGrave } from "@/app/lib/report-severity";
import { getPlazoIncidenciaHasta } from "@/app/lib/plazo-reserva";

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
          fecha_inicio: "2026-01-10",
          fecha_fin: "2026-01-10",
        },
        service: { proveedor_id: "p1" },
        reporterId: "c1",
        reporterRol: "cliente",
        motivo: "No avisó del retraso",
        comentario: "Llegó 40 minutos tarde sin avisar.",
        nowMs: Date.parse("2026-01-12T12:00:00.000Z"),
      },
    );

    expect(result.success).toBe(true);
    expect(result.motivoFinal).toBe("No avisó del retraso");
    expect(result.report_id).toBe("rep-1");
    expect(isMotivoGrave(result.motivoFinal)).toBe(false);
  });

  it("acepta incidencia dentro de plazo (cliente o proveedor)", async () => {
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
          insert: () => ({
            select: () => ({
              single: async () => ({ data: { id: "rep-2" }, error: null }),
            }),
          }),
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

    const booking = {
      id: "b2",
      cliente_id: "c1",
      estado: "en_curso",
      fecha_inicio: "2026-01-10",
      fecha_fin: "2026-01-12",
    };
    const hasta = getPlazoIncidenciaHasta(booking);
    const result = await registrarIncidenciaReserva(
      { from },
      {
        booking,
        service: { proveedor_id: "p1" },
        reporterId: "p1",
        reporterRol: "proveedor",
        motivo: "Cliente no apareció",
        comentario: "No llegó a la hora acordada.",
        nowMs: hasta.getTime() - 1000,
      },
    );
    expect(result.success).toBe(true);
  });

  it("rechaza incidencia fuera de plazo (es/en)", async () => {
    const from = vi.fn();
    const booking = {
      id: "b3",
      cliente_id: "c1",
      estado: "completada",
      fecha_inicio: "2026-01-10",
      fecha_fin: "2026-01-10",
    };
    const hasta = getPlazoIncidenciaHasta(booking);

    const es = await registrarIncidenciaReserva(
      { from },
      {
        booking,
        service: { proveedor_id: "p1" },
        reporterId: "c1",
        reporterRol: "cliente",
        motivo: "Problema",
        comentario: "Detalle",
        lang: "es",
        nowMs: hasta.getTime(),
      },
    );
    expect(es.success).toBeUndefined();
    expect(es.status).toBe(400);
    expect(es.code).toBe("plazo_incidencia_expirado");
    expect(es.error).toBe(PLAZO_INCIDENCIA_MSG_ES);
    expect(from).not.toHaveBeenCalled();

    const en = await registrarIncidenciaReserva(
      { from },
      {
        booking,
        service: { proveedor_id: "p1" },
        reporterId: "c1",
        reporterRol: "cliente",
        motivo: "Issue",
        comentario: "Details",
        lang: "en",
        nowMs: hasta.getTime() + 1,
      },
    );
    expect(en.status).toBe(400);
    expect(en.error).toBe(PLAZO_INCIDENCIA_MSG_EN);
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
