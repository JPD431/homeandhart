import { describe, expect, it } from "vitest";
import {
  classifySexualesForSupportDigest,
  daysUntilSexualesCaduca,
  resolveSexualesExpiryAction,
  sexualesCaducaYmd,
  todayYmdUtc,
} from "@/app/lib/cert-sexuales-caducidad";

const TODAY = new Date("2026-12-13T12:00:00.000Z");

describe("sexualesCaducaYmd / daysUntil", () => {
  it("caduca = emisión + 1 año", () => {
    expect(sexualesCaducaYmd("2025-12-13")).toBe("2026-12-13");
    expect(sexualesCaducaYmd("2025-06-01")).toBe("2026-06-01");
  });

  it("daysUntil con fechas fijas", () => {
    expect(daysUntilSexualesCaduca("2025-12-13", TODAY)).toBe(0);
    expect(daysUntilSexualesCaduca("2025-12-14", TODAY)).toBe(1);
    expect(daysUntilSexualesCaduca("2025-11-13", TODAY)).toBe(-30);
    expect(daysUntilSexualesCaduca("2025-12-20", TODAY)).toBe(7);
    expect(daysUntilSexualesCaduca("2026-01-12", TODAY)).toBe(30);
    expect(todayYmdUtc(TODAY)).toBe("2026-12-13");
  });
});

describe("resolveSexualesExpiryAction", () => {
  it("sin fecha → null", () => {
    expect(
      resolveSexualesExpiryAction({
        emitidoAt: null,
        approved: true,
        today: TODAY,
      }),
    ).toBeNull();
  });

  it("caducado solo si sigue aprobado", () => {
    expect(
      resolveSexualesExpiryAction({
        emitidoAt: "2025-12-13",
        approved: true,
        today: TODAY,
      })?.kind,
    ).toBe("caducado");
    expect(
      resolveSexualesExpiryAction({
        emitidoAt: "2025-12-13",
        approved: false,
        today: TODAY,
      }),
    ).toBeNull();
    expect(
      resolveSexualesExpiryAction({
        emitidoAt: "2025-11-01",
        approved: true,
        today: TODAY,
      })?.kind,
    ).toBe("caducado");
  });

  it("aviso7 con ≤7 días y sin flag", () => {
    expect(
      resolveSexualesExpiryAction({
        emitidoAt: "2025-12-20",
        approved: true,
        today: TODAY,
      })?.kind,
    ).toBe("aviso7");
    expect(
      resolveSexualesExpiryAction({
        emitidoAt: "2025-12-20",
        approved: true,
        aviso7At: "2026-12-10T00:00:00.000Z",
        aviso30At: "2026-12-01T00:00:00.000Z",
        today: TODAY,
      }),
    ).toBeNull();
  });

  it("aviso30 con ≤30 y >7 días", () => {
    expect(
      resolveSexualesExpiryAction({
        emitidoAt: "2026-01-12",
        approved: false,
        today: TODAY,
      })?.kind,
    ).toBe("aviso30");
    expect(
      resolveSexualesExpiryAction({
        emitidoAt: "2026-01-12",
        approved: true,
        aviso30At: "2026-12-01T00:00:00.000Z",
        today: TODAY,
      }),
    ).toBeNull();
  });

  it("prioriza aviso7 sobre aviso30 en la ventana de 7 días", () => {
    const r = resolveSexualesExpiryAction({
      emitidoAt: "2025-12-18",
      approved: true,
      today: TODAY,
    });
    expect(r?.kind).toBe("aviso7");
    expect(r?.daysLeft).toBe(5);
  });

  it("idempotente: segunda pasada el mismo día no repite avisos", () => {
    expect(
      resolveSexualesExpiryAction({
        emitidoAt: "2026-01-12",
        approved: true,
        aviso30At: "2026-12-13T08:00:00.000Z",
        today: TODAY,
      }),
    ).toBeNull();
    expect(
      resolveSexualesExpiryAction({
        emitidoAt: "2025-12-20",
        approved: true,
        aviso7At: "2026-12-13T08:00:00.000Z",
        aviso30At: "2026-12-13T08:00:00.000Z",
        today: TODAY,
      }),
    ).toBeNull();
  });
});

describe("classifySexualesForSupportDigest", () => {
  it("sin fecha solo si aprobado", () => {
    expect(
      classifySexualesForSupportDigest({
        approved: true,
        emitidoAt: null,
        today: TODAY,
      }),
    ).toBe("sin_fecha");
    expect(
      classifySexualesForSupportDigest({
        approved: false,
        emitidoAt: null,
        today: TODAY,
      }),
    ).toBeNull();
  });

  it("caduca_en_30 y caducado_hoy", () => {
    expect(
      classifySexualesForSupportDigest({
        approved: true,
        emitidoAt: "2026-01-12",
        today: TODAY,
      }),
    ).toBe("caduca_en_30");
    expect(
      classifySexualesForSupportDigest({
        approved: true,
        emitidoAt: "2025-12-13",
        today: TODAY,
      }),
    ).toBe("caducado_hoy");
    expect(
      classifySexualesForSupportDigest({
        approved: true,
        emitidoAt: "2026-06-01",
        today: TODAY,
      }),
    ).toBe("ok");
  });
});
