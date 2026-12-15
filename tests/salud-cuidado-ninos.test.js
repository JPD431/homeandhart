import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { translations } from "@/app/lib/i18n";
import {
  SALUD_FIELD_LIMITS,
  SALUD_PURGA_DIAS_TRAS_FIN,
  SALUD_VISIBLE_ESTADOS,
  canViewSaludCuidado,
  deleteSaludCuidadoForCliente,
  findNinosBookingId,
  saludCuidadoHasData,
  shouldPurgeSaludByAge,
  shouldPurgeSaludByEstado,
  validateSaludCuidadoForComplete,
} from "@/app/lib/salud-cuidado";
import { runSaludCuidadoPurgaCron } from "@/app/lib/cron/salud-purga";

const ROOT = process.cwd();
const MIGRATION = readFileSync(
  join(ROOT, "supabase/migrations/20261215190000_booking_salud_cuidado.sql"),
  "utf8",
);

describe("migración booking_salud_cuidado", () => {
  it("crea tabla, RLS, select participantes y tipos de consentimiento", () => {
    expect(MIGRATION).toMatch(/CREATE TABLE IF NOT EXISTS public\.booking_salud_cuidado/);
    expect(MIGRATION).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(MIGRATION).toMatch(/FOR SELECT/);
    expect(MIGRATION).toMatch(/confirmada.*en_curso.*completada|confirmada',\s*'en_curso',\s*'completada/);
    expect(MIGRATION).toMatch(/salud_consentimiento/);
    expect(MIGRATION).toMatch(/salud_legitimacion/);
    expect(MIGRATION).not.toMatch(/CREATE POLICY[\s\S]*FOR INSERT/);
    expect(MIGRATION).not.toMatch(/delete_account_anonymize/);
  });
});

describe("validateSaludCuidadoForComplete", () => {
  it("vacío → skip sin guardar", () => {
    const r = validateSaludCuidadoForComplete({
      body: {},
      hasNinosVertical: true,
    });
    expect(r).toEqual({ ok: true, skip: true });
  });

  it("sin niñera + con datos → 400", () => {
    const r = validateSaludCuidadoForComplete({
      body: { salud_cuidado: { alergias: "lactosa" } },
      hasNinosVertical: false,
    });
    expect(r.ok).toBe(false);
    expect(r.status).toBe(400);
    expect(r.code).toBe("salud_cuidado_vertical");
  });

  it("sin niñera + vacío → skip", () => {
    expect(
      validateSaludCuidadoForComplete({
        body: { salud_cuidado: {} },
        hasNinosVertical: false,
      }).skip,
    ).toBe(true);
  });

  it("con datos sin casillas → 400", () => {
    const r = validateSaludCuidadoForComplete({
      body: {
        salud_cuidado: {
          alergias: "cacahuetes",
          consentimiento: false,
          legitimacion: false,
        },
      },
      hasNinosVertical: true,
    });
    expect(r.ok).toBe(false);
    expect(r.status).toBe(400);
    expect(r.missing).toEqual(
      expect.arrayContaining(["salud_consentimiento", "salud_legitimacion"]),
    );
  });

  it("con datos y casillas → row normalizada", () => {
    const r = validateSaludCuidadoForComplete({
      body: {
        salud_cuidado: {
          alergias: "  polen  ",
          medicacion: "",
          consentimiento: true,
          legitimacion: true,
        },
      },
      hasNinosVertical: true,
    });
    expect(r.ok).toBe(true);
    expect(r.skip).toBe(false);
    expect(r.row.alergias).toBe("polen");
    expect(r.row.medicacion).toBeNull();
  });

  it("rechaza campo demasiado largo", () => {
    const r = validateSaludCuidadoForComplete({
      body: {
        salud_cuidado: {
          alergias: "x".repeat(SALUD_FIELD_LIMITS.alergias + 1),
          consentimiento: true,
          legitimacion: true,
        },
      },
      hasNinosVertical: true,
    });
    expect(r.ok).toBe(false);
    expect(r.code).toBe("salud_cuidado_field_too_long");
  });
});

describe("visibilidad Datos de cuidado", () => {
  it("solo confirmada/en_curso/completada y participante", () => {
    expect(SALUD_VISIBLE_ESTADOS).toEqual([
      "confirmada",
      "en_curso",
      "completada",
    ]);
    expect(
      canViewSaludCuidado({ estado: "confirmada", viewerRole: "proveedor" }),
    ).toBe(true);
    expect(
      canViewSaludCuidado({ estado: "pendiente", viewerRole: "cliente" }),
    ).toBe(false);
    expect(
      canViewSaludCuidado({ estado: "confirmada", viewerRole: null }),
    ).toBe(false);
  });
});

describe("purga salud", () => {
  it("30 días tras fin efectivo", () => {
    const booking = { fecha_inicio: "2026-01-01", fecha_fin: null };
    expect(
      shouldPurgeSaludByAge(booking, new Date("2026-01-30T12:00:00.000Z")),
    ).toBe(false);
    expect(
      shouldPurgeSaludByAge(booking, new Date("2026-01-31T00:00:00.000Z")),
    ).toBe(true);
    expect(SALUD_PURGA_DIAS_TRAS_FIN).toBe(30);
  });

  it("cancelada/rechazada inmediata", () => {
    expect(shouldPurgeSaludByEstado("cancelada")).toBe(true);
    expect(shouldPurgeSaludByEstado("rechazada")).toBe(true);
    expect(shouldPurgeSaludByEstado("confirmada")).toBe(false);
  });

  it("cron idempotente borra por estado y antigüedad", async () => {
    const deleted = [];
    const rows = [
      {
        booking_id: "b1",
        bookings: {
          id: "b1",
          estado: "cancelada",
          fecha_inicio: "2026-06-01",
          fecha_fin: null,
        },
      },
      {
        booking_id: "b2",
        bookings: {
          id: "b2",
          estado: "completada",
          fecha_inicio: "2025-01-01",
          fecha_fin: "2025-01-02",
        },
      },
      {
        booking_id: "b3",
        bookings: {
          id: "b3",
          estado: "en_curso",
          fecha_inicio: "2026-12-01",
          fecha_fin: null,
        },
      },
    ];

    let listCalls = 0;
    const admin = {
      from(table) {
        expect(table).toBe("booking_salud_cuidado");
        return {
          select() {
            return this;
          },
          order() {
            return this;
          },
          range() {
            listCalls += 1;
            // Primera pasada: las 3; tras borrados, vacío
            if (listCalls === 1) {
              return Promise.resolve({ data: rows, error: null });
            }
            return Promise.resolve({ data: [], error: null });
          },
          limit() {
            return this.range(0, 199);
          },
          delete() {
            return {
              in(_col, ids) {
                deleted.push(...ids);
                return {
                  select() {
                    return Promise.resolve({
                      data: ids.map((id) => ({ booking_id: id })),
                      error: null,
                    });
                  },
                };
              },
            };
          },
        };
      },
    };

    const stats = await runSaludCuidadoPurgaCron({
      supabaseAdmin: admin,
      now: new Date("2026-12-15T12:00:00.000Z"),
    });

    expect(stats.errors).toEqual([]);
    expect(deleted.sort()).toEqual(["b1", "b2"]);
    expect(stats.deleted).toBe(2);
    expect(stats.deleted_estado).toBe(1);
    expect(stats.deleted_age).toBe(1);

    // Segunda ejecución: nada que borrar
    const stats2 = await runSaludCuidadoPurgaCron({
      supabaseAdmin: admin,
      now: new Date("2026-12-15T12:00:00.000Z"),
    });
    expect(stats2.deleted).toBe(0);
  });
});

describe("deleteSaludCuidadoForCliente", () => {
  it("borra filas de bookings del cliente", async () => {
    const admin = {
      from(table) {
        if (table === "bookings") {
          return {
            select() {
              return this;
            },
            eq() {
              return Promise.resolve({
                data: [{ id: "b1" }, { id: "b2" }],
                error: null,
              });
            },
          };
        }
        if (table === "booking_salud_cuidado") {
          return {
            delete() {
              return {
                in() {
                  return {
                    select() {
                      return Promise.resolve({
                        data: [{ booking_id: "b1" }],
                        error: null,
                      });
                    },
                  };
                },
              };
            },
          };
        }
        throw new Error(table);
      },
    };
    const r = await deleteSaludCuidadoForCliente(admin, "user-1");
    expect(r).toEqual({ ok: true, deleted: 1 });
  });
});

describe("findNinosBookingId / hasData", () => {
  it("elige booking de vertical ninos", () => {
    const map = new Map([
      ["s1", { vertical: "alojamiento" }],
      ["s2", { vertical: "ninos" }],
    ]);
    expect(
      findNinosBookingId(
        [
          { id: "b-alo", service_id: "s1" },
          { id: "b-nin", service_id: "s2" },
        ],
        map,
      ),
    ).toBe("b-nin");
  });

  it("saludCuidadoHasData", () => {
    expect(saludCuidadoHasData({ alergias: "  " })).toBe(false);
    expect(saludCuidadoHasData({ alergias: "sí" })).toBe(true);
  });
});

describe("i18n y wiring", () => {
  it("casillas es exactas y en fieles", () => {
    expect(translations.es.saludCuidado.consentimiento).toBe(
      "Consiento expresamente que Home & Heart trate los datos de salud y necesidades de cuidado que facilito, con la única finalidad de gestionar este servicio y compartirlos con el cuidador. Puedo retirar este consentimiento en cualquier momento.",
    );
    expect(translations.es.saludCuidado.legitimacionA).toContain(
      "Declaro que estoy legitimado",
    );
    expect(translations.es.saludCuidado.legitimacionLink).toBe(
      "Política de privacidad",
    );
    expect(translations.en.saludCuidado.consentimiento).toMatch(
      /expressly consent/i,
    );
    expect(translations.es.saludCuidado.avisoChat).toContain(
      "No compartas datos de salud por el chat",
    );
  });

  it("complete, delete-account, diario, export y UI cableados", () => {
    const complete = readFileSync(
      join(ROOT, "app/api/bookings/complete/route.js"),
      "utf8",
    );
    expect(complete).toContain("validateSaludCuidadoForComplete");
    expect(complete).toContain("persistSaludCuidadoOrAbort");

    const del = readFileSync(
      join(ROOT, "app/lib/delete-account-execute.js"),
      "utf8",
    );
    expect(del).toContain("deleteSaludCuidadoForCliente");
    expect(del.indexOf("deleteSaludCuidadoForCliente")).toBeLessThan(
      del.indexOf("delete_account_anonymize"),
    );

    const diario = readFileSync(join(ROOT, "app/lib/cron/diario.js"), "utf8");
    expect(diario).toContain("runSaludCuidadoPurgaCron");
    expect(diario).not.toMatch(
      /salud_cuidado_purga[\s\S]{0,80}RETENTION/,
    );

    const exp = readFileSync(join(ROOT, "app/lib/export-user-data.js"), "utf8");
    expect(exp).toContain("booking_salud_cuidado");
    expect(exp).toContain("datos_cuidado_ninos");

    const chat = readFileSync(join(ROOT, "app/[lang]/chat/page.js"), "utf8");
    expect(chat).toContain("aviso-salud-chat");

    const reservar = readFileSync(
      join(ROOT, "app/[lang]/reservar/[serviceId]/page.js"),
      "utf8",
    );
    expect(reservar).toContain("SaludCuidadoFields");
    expect(reservar).toContain("salud_cuidado");
  });

  it("incidencias de reserva no usan salud_cuidado", () => {
    const incidencia = readFileSync(
      join(ROOT, "app/lib/booking-incidencia.js"),
      "utf8",
    );
    expect(incidencia).not.toContain("salud_cuidado");
    expect(incidencia).not.toContain("booking_salud_cuidado");
  });
});
