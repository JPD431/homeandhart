import { describe, expect, it } from "vitest";
import {
  CRON_COMPLETE_AFTER_HOURS,
  PLAZO_UNICO_HORAS,
  effectiveEndElapsedAfterHours,
  getBookingEffectiveEndDate,
  getPlazoIncidenciaHasta,
  isPlazoIncidenciaPasado,
} from "@/app/lib/plazo-reserva";

describe("plazo único 48 h", () => {
  it("constantes: 48 h de plazo; 72 = 24 + 48 (derivada histórica)", () => {
    expect(PLAZO_UNICO_HORAS).toBe(48);
    expect(CRON_COMPLETE_AFTER_HOURS).toBe(72);
    expect(CRON_COMPLETE_AFTER_HOURS).toBe(24 + PLAZO_UNICO_HORAS);
  });

  it("getBookingEffectiveEndDate: varios días usa fecha_fin", () => {
    expect(
      getBookingEffectiveEndDate({
        fecha_inicio: "2026-01-10",
        fecha_fin: "2026-01-12",
      }),
    ).toBe("2026-01-12");
  });

  it("getBookingEffectiveEndDate: 1 día / niñera sin fecha_fin → fecha_inicio", () => {
    expect(
      getBookingEffectiveEndDate({
        fecha_inicio: "2026-01-10",
        fecha_fin: null,
      }),
    ).toBe("2026-01-10");
    expect(
      getBookingEffectiveEndDate({ fecha_inicio: "2026-01-10", fecha_fin: "" }),
    ).toBe("2026-01-10");
  });

  it("getPlazoIncidenciaHasta: 1 día → día siguiente 00:00Z + 48 h", () => {
    const hasta = getPlazoIncidenciaHasta({
      fecha_inicio: "2026-01-10",
      fecha_fin: "2026-01-10",
    });
    // Fin día 10 → next day 11 00:00Z + 48 h = 13 00:00Z
    expect(hasta?.toISOString()).toBe("2026-01-13T00:00:00.000Z");
  });

  it("getPlazoIncidenciaHasta: varios días → tras fecha_fin", () => {
    const hasta = getPlazoIncidenciaHasta({
      fecha_inicio: "2026-01-10",
      fecha_fin: "2026-01-12",
    });
    // Fin 12 → next 13 00:00Z + 48 h = 15 00:00Z
    expect(hasta?.toISOString()).toBe("2026-01-15T00:00:00.000Z");
  });

  it("getPlazoIncidenciaHasta: niñera sin fecha_fin", () => {
    const hasta = getPlazoIncidenciaHasta({
      fecha_inicio: "2026-03-01",
      fecha_fin: null,
    });
    expect(hasta?.toISOString()).toBe("2026-03-04T00:00:00.000Z");
  });

  it("equivale al instante histórico (medianoche fin + 72 h)", () => {
    const booking = { fecha_inicio: "2026-01-10", fecha_fin: "2026-01-10" };
    const hasta = getPlazoIncidenciaHasta(booking);
    const legacyMs =
      Date.parse("2026-01-10T00:00:00.000Z") + CRON_COMPLETE_AFTER_HOURS * 3600 * 1000;
    expect(hasta?.getTime()).toBe(legacyMs);
  });

  it("cron libera justo al pasar el instante y no antes", () => {
    const booking = { fecha_inicio: "2026-01-10", fecha_fin: "2026-01-10" };
    const hasta = getPlazoIncidenciaHasta(booking);
    expect(hasta).not.toBeNull();
    const justBefore = hasta.getTime() - 1;
    const justAt = hasta.getTime();
    const justAfter = hasta.getTime() + 1;

    expect(isPlazoIncidenciaPasado(booking, justBefore)).toBe(false);
    expect(isPlazoIncidenciaPasado(booking, justAt)).toBe(true);
    expect(isPlazoIncidenciaPasado(booking, justAfter)).toBe(true);

    // Misma frontera que la fórmula legacy usada por el cron antiguo
    expect(
      effectiveEndElapsedAfterHours(booking, CRON_COMPLETE_AFTER_HOURS, justBefore),
    ).toBe(false);
    expect(
      effectiveEndElapsedAfterHours(booking, CRON_COMPLETE_AFTER_HOURS, justAt),
    ).toBe(true);
  });
});
