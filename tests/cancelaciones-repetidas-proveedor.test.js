import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CANCELACIONES_VENTANA_MESES,
  SUSPENSION_CANCELACIONES_DIAS,
  classifyCancelacionRepetida,
  expandFechasReserva,
  isSuspendidoPorCancelaciones,
  ventanaCancelacionesDesde,
} from "@/app/lib/cancelaciones-repetidas-core";
import {
  EMAIL_TIPO_2,
  EMAIL_TIPO_3_PROVEEDOR,
  EMAIL_TIPO_3_SOPORTE,
  EMAIL_TIPO_4_SOPORTE,
  aplicarConsecuenciasCancelacionProveedor,
  bloquearFechasReservaCancelada,
} from "@/app/lib/cancelaciones-repetidas-proveedor";
import { translations } from "@/app/lib/i18n";

vi.mock("server-only", () => ({}));

vi.mock("@/app/lib/send-platform-email", () => ({
  sendPlatformEmail: vi.fn(async () => ({ ok: true, status: 200 })),
}));

function makeAdmin({
  cancelCount = 0,
  profile = {},
  emailLogs = [],
  insertDisponibilidadError = null,
} = {}) {
  const state = {
    profile: { suspension_cancelaciones_hasta: null, ...profile },
    emailLogs: [...emailLogs],
    updates: [],
    insertsDisponibilidad: [],
    requiereRevision: false,
  };

  return {
    state,
    from(table) {
      if (table === "cancelaciones") {
        return {
          select(_cols, opts) {
            if (opts?.head && opts?.count === "exact") {
              return {
                eq() {
                  return {
                    eq() {
                      return {
                        eq() {
                          return {
                            gte: async () => ({
                              count: cancelCount,
                              error: null,
                            }),
                          };
                        },
                      };
                    },
                  };
                },
              };
            }
            return {
              eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
            };
          },
        };
      }
      if (table === "disponibilidad") {
        return {
          insert(row) {
            state.insertsDisponibilidad.push(row);
            return Promise.resolve({
              error: insertDisponibilidadError,
            });
          },
        };
      }
      if (table === "profiles") {
        return {
          select() {
            return {
              eq() {
                return {
                  maybeSingle: async () => ({
                    data: { ...state.profile },
                    error: null,
                  }),
                };
              },
            };
          },
          update(patch) {
            state.updates.push(patch);
            state.profile = { ...state.profile, ...patch };
            if (patch.requiere_revision_admin) {
              state.requiereRevision = true;
            }
            return {
              eq() {
                return Promise.resolve({ error: null });
              },
            };
          },
        };
      }
      if (table === "email_logs") {
        return {
          select() {
            return {
              eq(c1, v1) {
                return {
                  eq(c2, v2) {
                    return {
                      eq(c3, v3) {
                        const hit = state.emailLogs.find(
                          (r) =>
                            r.user_id === v1 &&
                            r.tipo === v2 &&
                            r.booking_id === v3,
                        );
                        return {
                          maybeSingle: async () => ({
                            data: hit || null,
                            error: null,
                          }),
                        };
                      },
                    };
                  },
                };
              },
            };
          },
          insert(row) {
            state.emailLogs.push(row);
            return Promise.resolve({ error: null });
          },
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  };
}

describe("cancelaciones-repetidas-proveedor (regla)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("clasifica 1ª / 2ª / 3ª / 4ª+", () => {
    expect(classifyCancelacionRepetida(1)).toEqual({
      ordinal: 1,
      action: "none",
    });
    expect(classifyCancelacionRepetida(2).action).toBe("block_dates_and_warn");
    expect(classifyCancelacionRepetida(3).action).toBe("suspend_7d");
    expect(classifyCancelacionRepetida(4).action).toBe("flag_admin");
    expect(classifyCancelacionRepetida(7).action).toBe("flag_admin");
  });

  it("ventana móvil de 12 meses con fecha fija", () => {
    expect(CANCELACIONES_VENTANA_MESES).toBe(12);
    expect(SUSPENSION_CANCELACIONES_DIAS).toBe(7);
    const now = new Date("2026-06-15T12:00:00.000Z");
    const since = ventanaCancelacionesDesde(now, 12);
    expect(since.toISOString()).toBe("2025-06-15T12:00:00.000Z");
  });

  it("1ª cancelación: sin acción extra", async () => {
    const { sendPlatformEmail } = await import("@/app/lib/send-platform-email");
    const admin = makeAdmin({ cancelCount: 1 });
    const result = await aplicarConsecuenciasCancelacionProveedor(admin, {
      proveedorId: "p1",
      bookingId: "b1",
      serviceId: "s1",
      fechaInicio: "2026-07-01",
      fechaFin: "2026-07-03",
      now: new Date("2026-06-01T00:00:00.000Z"),
    });
    expect(result.action).toBe("none");
    expect(sendPlatformEmail).not.toHaveBeenCalled();
    expect(admin.state.insertsDisponibilidad).toHaveLength(0);
  });

  it("2ª cancelación: bloquea fechas y avisa por email", async () => {
    const { sendPlatformEmail } = await import("@/app/lib/send-platform-email");
    const admin = makeAdmin({ cancelCount: 2 });
    const result = await aplicarConsecuenciasCancelacionProveedor(admin, {
      proveedorId: "p1",
      bookingId: "b2",
      serviceId: "s1",
      fechaInicio: "2026-07-01",
      fechaFin: "2026-07-02",
      now: new Date("2026-06-01T00:00:00.000Z"),
    });
    expect(result.action).toBe("block_dates_and_warn");
    expect(result.fechas_bloqueadas).toEqual(["2026-07-01", "2026-07-02"]);
    expect(sendPlatformEmail).toHaveBeenCalledWith(
      expect.objectContaining({ tipo: "proveedor_cancelacion_2_aviso" }),
    );
    expect(admin.state.emailLogs.some((e) => e.tipo === EMAIL_TIPO_2)).toBe(
      true,
    );
  });

  it("3ª cancelación: suspensión 7 días + emails", async () => {
    const { sendPlatformEmail } = await import("@/app/lib/send-platform-email");
    const now = new Date("2026-06-01T12:00:00.000Z");
    const admin = makeAdmin({ cancelCount: 3 });
    const result = await aplicarConsecuenciasCancelacionProveedor(admin, {
      proveedorId: "p1",
      bookingId: "b3",
      serviceId: "s1",
      fechaInicio: "2026-07-01",
      fechaFin: "2026-07-01",
      now,
    });
    expect(result.action).toBe("suspend_7d");
    expect(result.suspension_hasta).toBeTruthy();
    const until = new Date(result.suspension_hasta);
    expect(until.getTime() - now.getTime()).toBe(
      SUSPENSION_CANCELACIONES_DIAS * 24 * 60 * 60 * 1000,
    );
    expect(isSuspendidoPorCancelaciones(admin.state.profile, now)).toBe(true);
    expect(isSuspendidoPorCancelaciones(admin.state.profile, until)).toBe(false);
    const tipos = sendPlatformEmail.mock.calls.map((c) => c[0]?.tipo);
    expect(tipos).toContain("proveedor_cancelacion_3_suspension");
    expect(tipos).toContain("soporte_cancelacion_repetida");
  });

  it("4ª cancelación: flag admin + email soporte", async () => {
    const { sendPlatformEmail } = await import("@/app/lib/send-platform-email");
    const admin = makeAdmin({ cancelCount: 4 });
    const result = await aplicarConsecuenciasCancelacionProveedor(admin, {
      proveedorId: "p1",
      bookingId: "b4",
      serviceId: "s1",
      fechaInicio: "2026-07-01",
      fechaFin: "2026-07-01",
      now: new Date("2026-06-01T00:00:00.000Z"),
    });
    expect(result.action).toBe("flag_admin");
    expect(admin.state.requiereRevision).toBe(true);
    expect(sendPlatformEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        tipo: "soporte_cancelacion_repetida",
        kind: "revision_4",
      }),
    );
  });

  it("idempotencia: reintentar 2ª no reenvía email", async () => {
    const { sendPlatformEmail } = await import("@/app/lib/send-platform-email");
    const admin = makeAdmin({
      cancelCount: 2,
      emailLogs: [
        { user_id: "p1", tipo: EMAIL_TIPO_2, booking_id: "b2" },
      ],
    });
    await aplicarConsecuenciasCancelacionProveedor(admin, {
      proveedorId: "p1",
      bookingId: "b2",
      serviceId: "s1",
      fechaInicio: "2026-07-01",
      fechaFin: "2026-07-01",
      now: new Date("2026-06-01T00:00:00.000Z"),
    });
    expect(sendPlatformEmail).not.toHaveBeenCalled();
  });

  it("idempotencia: reintentar 3ª no vuelve a suspender/email", async () => {
    const { sendPlatformEmail } = await import("@/app/lib/send-platform-email");
    const admin = makeAdmin({
      cancelCount: 3,
      profile: {
        suspension_cancelaciones_hasta: "2026-06-08T12:00:00.000Z",
      },
      emailLogs: [
        { user_id: "p1", tipo: EMAIL_TIPO_3_PROVEEDOR, booking_id: "b3" },
        { user_id: "p1", tipo: EMAIL_TIPO_3_SOPORTE, booking_id: "b3" },
      ],
    });
    const before = admin.state.profile.suspension_cancelaciones_hasta;
    await aplicarConsecuenciasCancelacionProveedor(admin, {
      proveedorId: "p1",
      bookingId: "b3",
      serviceId: "s1",
      fechaInicio: "2026-07-01",
      fechaFin: "2026-07-01",
      now: new Date("2026-06-01T12:00:00.000Z"),
    });
    expect(sendPlatformEmail).not.toHaveBeenCalled();
    expect(admin.state.profile.suspension_cancelaciones_hasta).toBe(before);
  });

  it("expandFechasReserva y bloqueo ya existente no rompe", async () => {
    expect(expandFechasReserva("2026-01-01", "2026-01-03")).toEqual([
      "2026-01-01",
      "2026-01-02",
      "2026-01-03",
    ]);
    const admin = makeAdmin({
      insertDisponibilidadError: {
        code: "23P01",
        message: "conflicting key value violates exclusion constraint",
      },
    });
    const block = await bloquearFechasReservaCancelada(admin, {
      serviceId: "s1",
      fechaInicio: "2026-01-01",
      fechaFin: "2026-01-01",
    });
    expect(block.ok).toBe(true);
    expect(block.blocked).toContain("2026-01-01");
  });

  it("FAQ y email 2.ª alineados: fechas bloqueadas + aviso 3.ª", () => {
    expect(translations.es.garantia.faq3A).toMatch(/2\.ª cancelación/);
    expect(translations.es.garantia.faq3A).toMatch(/bloquea en su calendario/);
    expect(translations.es.garantia.faq3A).toMatch(/suspendidos 7 días/);
    expect(translations.es.garantia.faq3A).toMatch(/no se ven afectadas/);
    expect(translations.es.garantia.faq3A).not.toMatch(/valoración/);
    expect(translations.en.garantia.faq3A).toMatch(/2nd cancellation/i);
    expect(translations.en.garantia.faq3A).toMatch(/blocks that booking's dates/i);
    expect(translations.en.garantia.faq3A).toMatch(/suspended for 7 days/i);
    expect(translations.en.garantia.faq3A).not.toMatch(/rating/);

    const emailSrc = readFileSync(
      join(process.cwd(), "app/lib/platform-email-dispatch.js"),
      "utf8",
    );
    expect(emailSrc).toMatch(
      /Es tu segunda cancelación en los últimos 12 meses\. Hemos bloqueado en tu calendario/,
    );
    expect(emailSrc).toMatch(
      /Si cancelas una tercera reserva, tus anuncios quedarán suspendidos durante 7 días/,
    );
    expect(emailSrc).toMatch(
      /This is your second cancellation in the last 12 months\. We have blocked the cancelled booking's dates/,
    );
    expect(emailSrc).toMatch(
      /If you cancel a third booking, your listings will be suspended for 7 days/,
    );
  });

  it("FAQ y wiring sin tocar legal; migración sin GRANT a authenticated", () => {
    const migration = readFileSync(
      join(
        process.cwd(),
        "supabase/migrations/20261213210000_suspension_cancelaciones_proveedor.sql",
      ),
      "utf8",
    );
    expect(migration).toMatch(/suspension_cancelaciones_hasta/);
    expect(migration).toMatch(/AS suspendido_cancelaciones/);
    expect(migration).not.toMatch(
      /nombre_comercial,\s*\n\s*suspension_cancelaciones_hasta\s*\nFROM/m,
    );
    expect(migration).toMatch(/GRANT SELECT ON public\.profiles_public/);
    expect(migration).not.toMatch(
      /GRANT\s+(SELECT|ALL|INSERT|UPDATE|DELETE).*\bON\s+public\.profiles\b/i,
    );

    expect(
      isSuspendidoPorCancelaciones({ suspendido_cancelaciones: true }),
    ).toBe(true);
    expect(
      isSuspendidoPorCancelaciones({ suspendido_cancelaciones: false }),
    ).toBe(false);

    const privacy = readFileSync(
      join(process.cwd(), "app/lib/location-privacy.js"),
      "utf8",
    );
    expect(privacy).toMatch(/suspendido_cancelaciones/);
    expect(privacy).not.toMatch(/suspension_cancelaciones_hasta/);

    const buscar = readFileSync(
      join(process.cwd(), "app/[lang]/buscar/page.js"),
      "utf8",
    );
    expect(buscar).toMatch(/profiles_public\.suspendido_cancelaciones/);
    expect(buscar).not.toMatch(/suspension_cancelaciones_hasta/);

    const complete = readFileSync(
      join(process.cwd(), "app/api/bookings/complete/route.js"),
      "utf8",
    );
    expect(complete).toMatch(/suspension_cancelaciones_hasta/);
    expect(complete).toMatch(/getServiceBookabilityIssue/);

    const cancelSrc = readFileSync(
      join(process.cwd(), "app/api/bookings/cancel-proveedor/route.js"),
      "utf8",
    );
    expect(cancelSrc).toMatch(/aplicarConsecuenciasCancelacionProveedor/);

    const legal = readFileSync(
      join(process.cwd(), "app/[lang]/legal/cancelaciones/page.js"),
      "utf8",
    );
    expect(legal.length).toBeGreaterThan(0);
    expect(legal).not.toMatch(/en revisión/);
  });
});
