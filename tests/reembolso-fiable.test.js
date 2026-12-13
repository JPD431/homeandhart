import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  REEMBOLSO_ALERTA_DIAS,
  REEMBOLSO_MAX_INTENTOS,
  getReembolsoIdempotencyKey,
  getReembolsoTarjetaPendiente,
  isReembolsoPendienteUi,
  registrarResultadoReembolso,
  runReembolsosPendientes,
} from "@/app/lib/reembolso-fiable";
import { getCancelRefundBreakdown } from "@/app/lib/booking-display";
import { translations } from "@/app/lib/i18n";

vi.mock("server-only", () => ({}));

vi.mock("@/app/lib/send-platform-email", () => ({
  sendPlatformEmail: vi.fn(async () => ({ ok: true, status: 200 })),
}));

vi.mock("@/app/lib/stripe-reembolso", async () => {
  const actual = await vi.importActual("@/app/lib/stripe-reembolso");
  return {
    ...actual,
    aplicarReembolsoStripeBooking: vi.fn(),
  };
});

vi.mock("@/app/lib/pago-liberado-notify", () => ({
  notifyProveedoresPagosLiberados: vi.fn(async () => {}),
}));

function makeSupabase({ bookings = [], emailLogs = [] } = {}) {
  const state = {
    bookings: bookings.map((b) => ({ ...b })),
    emailLogs: [...emailLogs],
    updates: [],
  };

  return {
    state,
    from(table) {
      if (table === "bookings") {
        return {
          select() {
            return {
              eq(col, val) {
                const filtered = state.bookings.filter((b) => b[col] === val);
                return {
                  in(_c, vals) {
                    const set = new Set(vals);
                    return Promise.resolve({
                      data: filtered.filter((b) => set.has(b.estado)),
                      error: null,
                    });
                  },
                  maybeSingle: async () => ({
                    data: filtered[0] || null,
                    error: null,
                  }),
                };
              },
            };
          },
          update(patch) {
            state.updates.push(patch);
            return {
              eq(col, val) {
                state.bookings = state.bookings.map((b) =>
                  b[col] === val ? { ...b, ...patch } : b,
                );
                return {
                  eq() {
                    return Promise.resolve({ error: null });
                  },
                  then(resolve) {
                    return resolve({ error: null });
                  },
                };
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

describe("reembolso-fiable", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("marca completado cuando Stripe OK", async () => {
    const supabase = makeSupabase({
      bookings: [
        {
          id: "b1",
          cliente_id: "c1",
          estado: "cancelada",
          reembolso_estado: null,
          reembolso_intentos: 0,
        },
      ],
    });
    const result = await registrarResultadoReembolso(
      supabase,
      supabase.state.bookings[0],
      { stripe_ok: true },
    );
    expect(result.estado).toBe("completado");
    expect(supabase.state.updates[0].reembolso_estado).toBe("completado");
  });

  it("marca pendiente al fallar y reintenta hasta completado", async () => {
    const { aplicarReembolsoStripeBooking } = await import(
      "@/app/lib/stripe-reembolso"
    );
    const { sendPlatformEmail } = await import("@/app/lib/send-platform-email");

    const booking = {
      id: "b2",
      cliente_id: "c1",
      estado: "cancelada",
      payment_intent_id: "pi_1",
      reembolso_estado: null,
      reembolso_intentos: 0,
      reembolso_cliente_total: 50,
      reembolso_cliente_credito: 0,
    };
    const supabase = makeSupabase({ bookings: [booking] });

    const first = await registrarResultadoReembolso(supabase, booking, {
      stripe_ok: false,
      stripe_error: "card_error",
    });
    expect(first.estado).toBe("pendiente");
    expect(first.intentos).toBe(1);
    expect(sendPlatformEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        tipo: "soporte_reembolso_alerta",
        kind: "pendiente",
      }),
    );

    aplicarReembolsoStripeBooking.mockResolvedValueOnce({ stripe_ok: true });
    const pending = {
      ...supabase.state.bookings[0],
      reembolso_estado: "pendiente",
      reembolso_intentos: 1,
      reembolso_pendiente_desde: new Date().toISOString(),
      reembolso_cliente_total: 50,
      reembolso_cliente_credito: 0,
      payment_intent_id: "pi_1",
      estado: "cancelada",
      cliente_id: "c1",
      id: "b2",
    };
    supabase.state.bookings = [pending];

    const stats = await runReembolsosPendientes(supabase, {}, {});
    expect(stats.retried).toBe(1);
    expect(stats.completed).toBe(1);
    expect(aplicarReembolsoStripeBooking).toHaveBeenCalledWith(
      expect.anything(),
      "pi_1",
      50,
      expect.objectContaining({
        idempotencyKey: "refund:cancel-cliente:b2",
      }),
    );
  });

  it("tras 5 fallos marca fallido y alerta", async () => {
    const { sendPlatformEmail } = await import("@/app/lib/send-platform-email");
    const booking = {
      id: "b3",
      cliente_id: "c1",
      estado: "cancelada",
      reembolso_estado: "pendiente",
      reembolso_intentos: 4,
      reembolso_pendiente_desde: new Date().toISOString(),
    };
    const supabase = makeSupabase({ bookings: [booking] });
    const result = await registrarResultadoReembolso(supabase, booking, {
      stripe_ok: false,
      stripe_error: "still failing",
    });
    expect(result.estado).toBe("fallido");
    expect(result.intentos).toBe(5);
    expect(REEMBOLSO_MAX_INTENTOS).toBe(5);
    expect(sendPlatformEmail).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "fallido" }),
    );
  });

  it("avisa a soporte si lleva 10+ días en pendiente (sin duplicar)", async () => {
    const { sendPlatformEmail } = await import("@/app/lib/send-platform-email");
    const { aplicarReembolsoStripeBooking } = await import(
      "@/app/lib/stripe-reembolso"
    );
    aplicarReembolsoStripeBooking.mockResolvedValue({
      stripe_ok: false,
      stripe_error: "timeout",
    });

    const tenDaysAgo = new Date(
      Date.now() - (REEMBOLSO_ALERTA_DIAS + 1) * 24 * 60 * 60 * 1000,
    ).toISOString();

    const booking = {
      id: "b4",
      cliente_id: "c1",
      estado: "cancelada",
      payment_intent_id: "pi_4",
      reembolso_estado: "pendiente",
      reembolso_intentos: 1,
      reembolso_pendiente_desde: tenDaysAgo,
      reembolso_cliente_total: 20,
      reembolso_cliente_credito: 0,
    };
    const supabase = makeSupabase({ bookings: [booking] });

    await runReembolsosPendientes(supabase, {}, { now: new Date() });
    expect(sendPlatformEmail).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "10d" }),
    );

    sendPlatformEmail.mockClear();
    supabase.state.emailLogs.push({
      user_id: "c1",
      tipo: "soporte_reembolso_10d",
      booking_id: "b4",
    });
    // sync booking intentos after first retry
    supabase.state.bookings[0] = {
      ...supabase.state.bookings[0],
      ...supabase.state.updates[supabase.state.updates.length - 1],
      reembolso_estado: "pendiente",
      reembolso_intentos: 2,
      reembolso_pendiente_desde: tenDaysAgo,
      reembolso_cliente_total: 20,
      reembolso_cliente_credito: 0,
      payment_intent_id: "pi_4",
      estado: "cancelada",
      cliente_id: "c1",
      id: "b4",
    };

    await runReembolsosPendientes(supabase, {}, { now: new Date() });
    const kinds = sendPlatformEmail.mock.calls.map((c) => c[0]?.kind);
    expect(kinds).not.toContain("10d");
  });

  it("idempotency keys según estado de cancelación", () => {
    expect(
      getReembolsoIdempotencyKey({ id: "x", estado: "cancelada" }),
    ).toBe("refund:cancel-cliente:x");
    expect(
      getReembolsoIdempotencyKey({ id: "x", estado: "cancelada_proveedor" }),
    ).toBe("refund:cancel-proveedor:x");
    expect(
      getReembolsoTarjetaPendiente({
        reembolso_cliente_total: 40,
        reembolso_cliente_credito: 10,
      }),
    ).toBe(30);
  });

  it("UI: breakdown pendiente no se presenta como dinero ya devuelto", () => {
    expect(isReembolsoPendienteUi({ reembolso_estado: "pendiente" })).toBe(
      true,
    );
    const pending = getCancelRefundBreakdown({
      estado: "cancelada",
      precio_total: 100,
      reembolso_cliente_total: 100,
      reembolso_cliente_pct: 100,
      reembolso_cliente_credito: 0,
      reembolso_estado: "pendiente",
    });
    expect(pending.reembolsoPendiente).toBe(true);

    const done = getCancelRefundBreakdown({
      estado: "cancelada",
      precio_total: 100,
      reembolso_cliente_total: 100,
      reembolso_cliente_pct: 100,
      reembolso_cliente_credito: 0,
      reembolso_estado: "completado",
    });
    expect(done.reembolsoPendiente).toBe(false);

    expect(translations.es.reserva.reembolsoEnTramite).toMatch(/tramitando/);
    expect(translations.en.reserva.reembolsoEnTramite).toMatch(/processing/i);
  });

  it("wiring: cron diario, admin bypass y migración", () => {
    const capturarSrc = readFileSync(
      join(process.cwd(), "app/lib/capturar-y-transferir.js"),
      "utf8",
    );
    expect(capturarSrc).toMatch(/allowBlockedEstados/);
    expect(capturarSrc).toMatch(/estado_bloqueado/);
    expect(capturarSrc).toMatch(/incidencia_resuelta/);

    const liberarSrc = readFileSync(
      join(process.cwd(), "app/lib/incidencia-liberar-proveedor.js"),
      "utf8",
    );
    expect(liberarSrc).toMatch(/allowBlockedEstados:\s*true/);

    const diarioSrc = readFileSync(
      join(process.cwd(), "app/lib/cron/diario.js"),
      "utf8",
    );
    expect(diarioSrc).toMatch(/reembolsos-pendientes/);

    const migration = readFileSync(
      join(
        process.cwd(),
        "supabase/migrations/20261213200000_bookings_reembolso_fiable.sql",
      ),
      "utf8",
    );
    expect(migration).toMatch(/reembolso_estado/);
    expect(migration).toMatch(/reembolso_intentos/);
    expect(migration).not.toMatch(/\bGRANT\s+(SELECT|ALL|INSERT|UPDATE|DELETE)\b/i);
    expect(migration).not.toMatch(/TO\s+authenticated/i);
  });
});

describe("capturarYTransferirPago guardia de estado", () => {
  beforeEach(() => {
    process.env.STRIPE_SECRET_KEY =
      process.env.STRIPE_SECRET_KEY || "sk_test_reembolso_fiable";
  });

  it("rechaza captura si la reserva está en incidencia", async () => {
    const { capturarYTransferirPago, ESTADOS_BLOQUEAN_CAPTURA } = await import(
      "@/app/lib/capturar-y-transferir"
    );
    expect(ESTADOS_BLOQUEAN_CAPTURA.has("incidencia")).toBe(true);

    const supabase = {
      from() {
        return {
          select() {
            return {
              eq() {
                return Promise.resolve({
                  data: [
                    {
                      id: "b-inc",
                      pago_liberado_at: null,
                      estado: "incidencia",
                    },
                  ],
                  error: null,
                });
              },
            };
          },
        };
      },
    };

    const result = await capturarYTransferirPago(supabase, "pi_blocked");
    expect(result.success).toBe(false);
    expect(result.error_code).toBe("estado_bloqueado");
    expect(result.error).toMatch(/incidencia/);
  });

  it("permite captura con allowBlockedEstados en resolución admin", async () => {
    const { capturarYTransferirPago } = await import(
      "@/app/lib/capturar-y-transferir"
    );

    const supabase = {
      from() {
        return {
          select() {
            return {
              eq() {
                return Promise.resolve({
                  data: [
                    {
                      id: "b-inc",
                      pago_liberado_at: new Date().toISOString(),
                      estado: "incidencia",
                    },
                  ],
                  error: null,
                });
              },
            };
          },
        };
      },
    };

    const result = await capturarYTransferirPago(supabase, "pi_ok", {
      allowBlockedEstados: true,
    });
    expect(result.success).toBe(true);
    expect(result.already_processed).toBe(true);
  });
});
