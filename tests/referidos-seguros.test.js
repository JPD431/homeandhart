import { describe, expect, it, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CODIGO_REFERIDO_ALPHABET,
  MOTIVO_CONCEDIDO,
  MOTIVO_IMPORTE_INSUFICIENTE,
  MOTIVO_REEMBOLSADA,
  MOTIVO_TOPE_ANUAL,
  MOTIVO_WAITING_72H,
  REFERIDO_INCIDENCIA_HORAS,
  REFERIDO_MIN_PAGO_EUR,
  REFERIDO_TOPE_ANUAL,
  evaluateReferidoBookingEligibility,
  generateCodigoReferido,
  isCodigoReferidoFormatoNuevo,
  stripePaidEur,
} from "@/app/lib/referidos-core";

vi.mock("server-only", () => ({}));

vi.mock("@/app/lib/send-platform-email", () => ({
  sendPlatformEmail: vi.fn(async () => ({ ok: true, status: 200 })),
}));

vi.mock("@/app/lib/referidos-antifraude", async () => {
  const actual = await vi.importActual("@/app/lib/referidos-antifraude");
  return {
    ...actual,
    collectReferidoAntifraudSignals: vi.fn(async () => ({
      card_fingerprint: false,
      registro_ip: false,
      telefono: false,
      senales: [],
    })),
    notifySoporteReferidoRetenido: vi.fn(async () => ({ sent: true })),
  };
});

import {
  countPremiosReferidor12m,
  rewardReferidorPrimeraReserva,
} from "@/app/lib/referidos";

/** Fin de servicio fijo: 2026-01-10 → 72h a partir de 2026-01-10T00:00Z = 2026-01-13T00:00Z */
const END_DATE = "2026-01-10";
const BEFORE_72H = Date.parse("2026-01-12T12:00:00.000Z");
const AFTER_72H = Date.parse("2026-01-13T01:00:00.000Z");

function baseBooking(overrides = {}) {
  return {
    id: "bk-1",
    cliente_id: "invitado-1",
    service_id: "svc-1",
    estado: "completada",
    familia_id: null,
    fecha_inicio: END_DATE,
    fecha_fin: END_DATE,
    precio_total: 50,
    credito_aplicado: 0,
    payment_intent_id: "pi_test",
    reembolso_estado: null,
    reembolso_cliente_total: null,
    reembolso_cliente_credito: null,
    services: { proveedor_id: "prov-other" },
    ...overrides,
  };
}

function makeSupabase({
  referido = {
    referido_por: "referidor-1",
    referido_premiado: false,
  },
  referidor = {
    id: "referidor-1",
    role: "cliente",
    reservas_sin_comision_cliente: 3,
    reservas_sin_comision_proveedor: 3,
    referidos_count: 0,
  },
  booking = baseBooking(),
  concedidos12m = 0,
  familiaMatch = false,
} = {}) {
  const state = {
    referido: { ...referido },
    referidor: { ...referidor },
    booking: { ...booking },
    logs: [],
    cupos: [],
    profileUpdates: [],
    referidorUpdates: [],
    concedidos12m,
  };

  return {
    state,
    async rpc(name, args = {}) {
      if (name === "grant_referido_cupo") {
        const tipo = args.p_tipo;
        if (tipo === "proveedor") {
          state.referidor.reservas_sin_comision_proveedor =
            (Number(state.referidor.reservas_sin_comision_proveedor) || 0) + 1;
        } else {
          state.referidor.reservas_sin_comision_cliente =
            (Number(state.referidor.reservas_sin_comision_cliente) || 0) + 1;
        }
        const id = `cupo-${state.cupos.length + 1}`;
        const concedido = new Date(args.p_concedido_at || Date.now());
        const caduca = new Date(concedido);
        caduca.setUTCMonth(caduca.getUTCMonth() + 6);
        state.cupos.push({
          id,
          referidor_id: args.p_referidor_id,
          log_id: args.p_log_id,
          tipo,
          concedido_at: concedido.toISOString(),
          caduca_at: caduca.toISOString(),
          estado: "disponible",
        });
        return { data: id, error: null };
      }
      return { data: null, error: null };
    },
    from(table) {
      if (table === "referido_cupos") {
        return {
          update(patch) {
            return {
              eq(col, val) {
                const row = state.cupos.find((c) => c.id === val);
                if (row) Object.assign(row, patch);
                return Promise.resolve({ error: null });
              },
            };
          },
        };
      }
      if (table === "profiles") {
        return {
          select(cols) {
            const isCount =
              typeof cols === "string" && cols.includes("id") === false
                ? false
                : false;
            void isCount;
            return {
              eq(col, val) {
                if (col === "id" && val === "invitado-1") {
                  return {
                    eq(col2, val2) {
                      // chained .eq("referido_premiado", false) after update
                      return {
                        select() {
                          return {
                            maybeSingle: async () => {
                              if (
                                col2 === "referido_premiado" &&
                                val2 === false &&
                                state.referido.referido_premiado
                              ) {
                                return { data: null, error: null };
                              }
                              return {
                                data: {
                                  referido_por: state.referido.referido_por,
                                },
                                error: null,
                              };
                            },
                          };
                        },
                        then(resolve) {
                          return resolve({ error: null });
                        },
                      };
                    },
                    maybeSingle: async () => {
                      if (val === state.referidor.id) {
                        return { data: { ...state.referidor }, error: null };
                      }
                      return { data: { ...state.referido }, error: null };
                    },
                    select() {
                      return {
                        maybeSingle: async () => ({
                          data: {
                            referido_por: state.referido.referido_por,
                          },
                          error: null,
                        }),
                      };
                    },
                  };
                }
                if (col === "id" && val === state.referidor.id) {
                  return {
                    maybeSingle: async () => ({
                      data: { ...state.referidor },
                      error: null,
                    }),
                  };
                }
                return {
                  maybeSingle: async () => ({ data: null, error: null }),
                };
              },
              not() {
                return {
                  eq() {
                    return { limit: async () => ({ data: [], error: null }) };
                  },
                };
              },
            };
          },
          update(patch) {
            return {
              eq(col, val) {
                if (col === "id" && val === "invitado-1") {
                  state.profileUpdates.push(patch);
                  state.referido = { ...state.referido, ...patch };
                  return {
                    eq(col2, val2) {
                      if (
                        col2 === "referido_premiado" &&
                        val2 === false &&
                        patch.referido_premiado === true
                      ) {
                        // already applied above
                      }
                      return {
                        select() {
                          return {
                            maybeSingle: async () => {
                              if (
                                state.referido.referido_premiado === true &&
                                patch.referido_premiado === true
                              ) {
                                return {
                                  data: {
                                    referido_por: state.referido.referido_por,
                                  },
                                  error: null,
                                };
                              }
                              return { data: null, error: null };
                            },
                          };
                        },
                        then(resolve) {
                          return resolve({ error: null });
                        },
                      };
                    },
                    then(resolve) {
                      return resolve({ error: null });
                    },
                  };
                }
                if (col === "id" && val === state.referidor.id) {
                  state.referidorUpdates.push(patch);
                  state.referidor = { ...state.referidor, ...patch };
                  return Promise.resolve({ error: null });
                }
                return Promise.resolve({ error: null });
              },
            };
          },
        };
      }

      if (table === "bookings") {
        return {
          select() {
            return {
              eq(col, val) {
                if (col === "id" && val === state.booking.id) {
                  return {
                    maybeSingle: async () => ({
                      data: { ...state.booking },
                      error: null,
                    }),
                  };
                }
                return {
                  eq() {
                    return {
                      order() {
                        return {
                          limit: async () => ({
                            data: [state.booking],
                            error: null,
                          }),
                        };
                      },
                    };
                  },
                  // resolvePremioTipoParaReferidorCliente: .eq().in().limit()
                  in() {
                    return {
                      limit: async () => ({ data: [], error: null }),
                    };
                  },
                  maybeSingle: async () => ({ data: null, error: null }),
                };
              },
            };
          },
        };
      }

      if (table === "familia_miembros") {
        return {
          select() {
            return {
              eq() {
                return {
                  eq() {
                    return {
                      eq() {
                        return {
                          maybeSingle: async () => ({
                            data: familiaMatch ? { id: "fm-1" } : null,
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
        };
      }

      if (table === "referidos_premios_log") {
        return {
          insert(row) {
            state.logs.push(row);
            const id = `log-${state.logs.length}`;
            return {
              select() {
                return {
                  maybeSingle: async () => ({ data: { id }, error: null }),
                };
              },
              then(resolve) {
                return resolve({ data: { id }, error: null });
              },
            };
          },
          select(_cols, opts) {
            if (opts?.head && opts?.count === "exact") {
              const filters = {};
              const chain = {
                eq(col, val) {
                  filters[col] = val;
                  return chain;
                },
                gte: async () => {
                  if (
                    filters.referidor_id === state.referidor.id &&
                    filters.resultado === "concedido"
                  ) {
                    return { count: state.concedidos12m, error: null };
                  }
                  return { count: 0, error: null };
                },
              };
              return chain;
            }
            const filters = {};
            const chain = {
              eq(col, val) {
                filters[col] = val;
                return chain;
              },
              is(col, val) {
                filters[`is:${col}`] = val;
                return chain;
              },
              order() {
                return chain;
              },
              limit() {
                return chain;
              },
              maybeSingle: async () => {
                if (
                  filters.resultado === "retenido" &&
                  filters[`is:resuelto_at`] === null
                ) {
                  return { data: null, error: null };
                }
                const found = state.logs.find(
                  (l) =>
                    l.resultado === (filters.resultado || "denegado") &&
                    l.referido_id === (filters.referido_id || "invitado-1") &&
                    (!filters.motivo || l.motivo === filters.motivo) &&
                    (!filters.booking_id || l.booking_id === filters.booking_id),
                );
                return {
                  data: found ? { id: "log-1" } : null,
                  error: null,
                };
              },
            };
            return chain;
          },
        };
      }

      return {
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
        }),
      };
    },
  };
}

describe("referidos-core: código e importe", () => {
  it("genera HH- + 8 chars del alfabeto seguro", () => {
    const code = generateCodigoReferido();
    expect(isCodigoReferidoFormatoNuevo(code)).toBe(true);
    expect(code).toHaveLength(11);
    const suffix = code.slice(3);
    for (const ch of suffix) {
      expect(CODIGO_REFERIDO_ALPHABET).toContain(ch);
    }
  });

  it("no acepta códigos con caracteres confusos en formato nuevo", () => {
    expect(isCodigoReferidoFormatoNuevo("HH-MARIA1234")).toBe(false);
    expect(isCodigoReferidoFormatoNuevo("HH-AAAAAAAA")).toBe(true);
  });

  it("stripePaidEur resta crédito", () => {
    expect(stripePaidEur({ precio_total: 50, credito_aplicado: 10 })).toBe(40);
    expect(stripePaidEur({ precio_total: 39, credito_aplicado: 0 })).toBe(39);
    expect(stripePaidEur({ precio_total: 40, credito_aplicado: 40 })).toBe(0);
  });
});

describe("evaluateReferidoBookingEligibility (fechas fijas)", () => {
  it("39 € → importe_insuficiente", () => {
    const r = evaluateReferidoBookingEligibility(
      baseBooking({ precio_total: 39, credito_aplicado: 0 }),
      { now: AFTER_72H },
    );
    expect(r.ok).toBe(false);
    expect(r.reason).toBe(MOTIVO_IMPORTE_INSUFICIENTE);
  });

  it("40 € tras 72 h → ok", () => {
    const r = evaluateReferidoBookingEligibility(
      baseBooking({ precio_total: 40 }),
      { now: AFTER_72H },
    );
    expect(r.ok).toBe(true);
    expect(r.paid).toBe(REFERIDO_MIN_PAGO_EUR);
  });

  it("40 € pero crédito deja 39 → insuficiente", () => {
    const r = evaluateReferidoBookingEligibility(
      baseBooking({ precio_total: 50, credito_aplicado: 11 }),
      { now: AFTER_72H },
    );
    expect(r.ok).toBe(false);
    expect(r.reason).toBe(MOTIVO_IMPORTE_INSUFICIENTE);
  });

  it("antes de 72 h → waiting_72h", () => {
    const r = evaluateReferidoBookingEligibility(baseBooking(), {
      now: BEFORE_72H,
    });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe(MOTIVO_WAITING_72H);
  });

  it("después de 72 h → ok", () => {
    const r = evaluateReferidoBookingEligibility(baseBooking(), {
      now: AFTER_72H,
    });
    expect(r.ok).toBe(true);
  });

  it("reembolsada → denegada", () => {
    const r = evaluateReferidoBookingEligibility(
      baseBooking({ reembolso_estado: "completado" }),
      { now: AFTER_72H },
    );
    expect(r.ok).toBe(false);
    expect(r.reason).toBe(MOTIVO_REEMBOLSADA);
  });

  it("cancelada → denegada", () => {
    const r = evaluateReferidoBookingEligibility(
      baseBooking({ estado: "cancelada" }),
      { now: AFTER_72H },
    );
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("cancelada");
  });
});

describe("rewardReferidorPrimeraReserva", () => {
  it("no premia antes de 72 h (sin marcar referido_premiado)", async () => {
    const sb = makeSupabase();
    const r = await rewardReferidorPrimeraReserva("invitado-1", sb, {
      bookingId: "bk-1",
      now: BEFORE_72H,
    });
    expect(r.rewarded).toBe(false);
    expect(r.reason).toBe(MOTIVO_WAITING_72H);
    expect(sb.state.referido.referido_premiado).toBe(false);
    expect(sb.state.logs).toHaveLength(0);
  });

  it("premia tras 72 h con ≥ 40 €", async () => {
    const sb = makeSupabase();
    const r = await rewardReferidorPrimeraReserva("invitado-1", sb, {
      bookingId: "bk-1",
      now: AFTER_72H,
    });
    expect(r.rewarded).toBe(true);
    expect(sb.state.referido.referido_premiado).toBe(true);
    expect(sb.state.referidor.reservas_sin_comision_cliente).toBe(4);
    expect(sb.state.logs.some((l) => l.resultado === "concedido")).toBe(true);
    expect(sb.state.logs.find((l) => l.resultado === "concedido").motivo).toBe(
      MOTIVO_CONCEDIDO,
    );
  });

  it("39 € no premia y registra denegación", async () => {
    const sb = makeSupabase({
      booking: baseBooking({ precio_total: 39 }),
    });
    const r = await rewardReferidorPrimeraReserva("invitado-1", sb, {
      bookingId: "bk-1",
      now: AFTER_72H,
    });
    expect(r.rewarded).toBe(false);
    expect(r.reason).toBe(MOTIVO_IMPORTE_INSUFICIENTE);
    expect(sb.state.referido.referido_premiado).toBe(false);
    expect(sb.state.logs[0]).toMatchObject({
      resultado: "denegado",
      motivo: MOTIVO_IMPORTE_INSUFICIENTE,
    });
    expect(sb.state.referido.premio_denegado_motivo).toBe(
      MOTIVO_IMPORTE_INSUFICIENTE,
    );
  });

  it("reembolsada no premia", async () => {
    const sb = makeSupabase({
      booking: baseBooking({ reembolso_estado: "completado" }),
    });
    const r = await rewardReferidorPrimeraReserva("invitado-1", sb, {
      bookingId: "bk-1",
      now: AFTER_72H,
    });
    expect(r.rewarded).toBe(false);
    expect(r.reason).toBe(MOTIVO_REEMBOLSADA);
    expect(sb.state.referido.referido_premiado).toBe(false);
  });

  it("tope 8: el 9.º se deniega con tope_anual", async () => {
    const sb = makeSupabase({ concedidos12m: REFERIDO_TOPE_ANUAL });
    const r = await rewardReferidorPrimeraReserva("invitado-1", sb, {
      bookingId: "bk-1",
      now: AFTER_72H,
    });
    expect(r.rewarded).toBe(false);
    expect(r.reason).toBe(MOTIVO_TOPE_ANUAL);
    expect(sb.state.referido.referido_premiado).toBe(false);
    expect(sb.state.referido.premio_denegado_motivo).toBe(MOTIVO_TOPE_ANUAL);
    expect(sb.state.logs[0]).toMatchObject({
      resultado: "denegado",
      motivo: MOTIVO_TOPE_ANUAL,
    });
  });

  it("con 7 concedidos el 8.º sí premia", async () => {
    const sb = makeSupabase({ concedidos12m: REFERIDO_TOPE_ANUAL - 1 });
    const r = await rewardReferidorPrimeraReserva("invitado-1", sb, {
      bookingId: "bk-1",
      now: AFTER_72H,
    });
    expect(r.rewarded).toBe(true);
  });

  it("idempotencia: ya premiado → not_eligible", async () => {
    const sb = makeSupabase({
      referido: {
        referido_por: "referidor-1",
        referido_premiado: true,
      },
    });
    const r = await rewardReferidorPrimeraReserva("invitado-1", sb, {
      bookingId: "bk-1",
      now: AFTER_72H,
    });
    expect(r.rewarded).toBe(false);
    expect(r.reason).toBe("not_eligible");
    expect(sb.state.logs).toHaveLength(0);
  });

  it("countPremiosReferidor12m usa ventana 12 meses", async () => {
    const sb = makeSupabase({ concedidos12m: 3 });
    const n = await countPremiosReferidor12m(sb, "referidor-1", {
      now: AFTER_72H,
    });
    expect(n).toBe(3);
  });
});

describe("migración y wiring", () => {
  it("migración sin GRANT a authenticated", () => {
    const migration = readFileSync(
      join(
        process.cwd(),
        "supabase/migrations/20261213220000_referidos_seguros.sql",
      ),
      "utf8",
    );
    expect(migration).toMatch(/generate_codigo_referido/);
    expect(migration).toMatch(/referidos_premios_log/);
    expect(migration).toMatch(/premio_denegado_motivo/);
    expect(migration).toMatch(/ABCDEFGHJKMNPQRSTUVWXYZ23456789/);
    expect(migration).not.toMatch(/\bGRANT\s+(SELECT|ALL|INSERT|UPDATE|DELETE)\b/i);
    expect(migration).not.toMatch(/TO\s+authenticated/i);
  });

  it("cron diario cablea referidos-premios", () => {
    const diario = readFileSync(
      join(process.cwd(), "app/lib/cron/diario.js"),
      "utf8",
    );
    expect(diario).toMatch(/referidos-premios/);
    expect(diario).toMatch(/runReferidosPremiosCron/);
  });

  it("validar tiene rate limit de fallos", () => {
    const src = readFileSync(
      join(process.cwd(), "app/api/referidos/validar/route.js"),
      "utf8",
    );
    expect(src).toMatch(/referidos-validar-fail/);
    expect(src).toMatch(/referidos-validar/);
  });

  it("constantes alineadas", () => {
    expect(REFERIDO_INCIDENCIA_HORAS).toBe(72);
    expect(REFERIDO_TOPE_ANUAL).toBe(8);
    expect(REFERIDO_MIN_PAGO_EUR).toBe(40);
  });
});
