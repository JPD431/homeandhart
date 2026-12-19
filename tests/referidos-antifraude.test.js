import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  MOTIVO_ANTIFRAUDE_IP_TELEFONO,
  MOTIVO_ANTIFRAUDE_TARJETA,
  SENAL_CARD,
  SENAL_IP,
  SENAL_TELEFONO,
  decideReferidoAntifraud,
  telefonoDigitsForMatch,
} from "@/app/lib/referidos-antifraude";
import { extractCardFingerprint } from "@/app/lib/user-card-fingerprints";
import {
  MOTIVO_CONCEDIDO,
  MOTIVO_TOPE_ANUAL,
  REFERIDO_TOPE_ANUAL,
} from "@/app/lib/referidos-core";
import {
  applyPremioReferidor,
  rewardReferidorPrimeraReserva,
  resolverPremioRetenidoConceder,
  resolverPremioRetenidoDenegar,
} from "@/app/lib/referidos";

vi.mock("server-only", () => ({}));

vi.mock("@/app/lib/send-platform-email", () => ({
  sendPlatformEmail: vi.fn(async () => ({ ok: true, status: 200 })),
}));

vi.mock("@/app/lib/referidos-antifraude", async () => {
  const actual = await vi.importActual("@/app/lib/referidos-antifraude");
  return {
    ...actual,
    collectReferidoAntifraudSignals: vi.fn(),
    notifySoporteReferidoRetenido: vi.fn(async () => ({ sent: true })),
  };
});

import {
  collectReferidoAntifraudSignals,
  notifySoporteReferidoRetenido,
} from "@/app/lib/referidos-antifraude";

const END_DATE = "2026-01-10";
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
  referido = { referido_por: "referidor-1", referido_premiado: false },
  referidor = {
    id: "referidor-1",
    role: "cliente",
    reservas_sin_comision_cliente: 3,
    reservas_sin_comision_proveedor: 3,
    referidos_count: 0,
  },
  booking = baseBooking(),
  concedidos12m = 0,
  retenidoPendiente = null,
  logById = null,
} = {}) {
  const state = {
    referido: { ...referido },
    referidor: { ...referidor },
    booking: { ...booking },
    logs: [],
    cupos: [],
    concedidos12m,
    retenidoPendiente,
    logById: logById ? { ...logById } : null,
  };

  function logSelectChain(filters = {}) {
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
      gte: async () => ({ count: state.concedidos12m, error: null }),
      maybeSingle: async () => {
        if (filters.id && state.logById?.id === filters.id) {
          if (
            filters.resultado &&
            state.logById.resultado !== filters.resultado
          ) {
            return { data: null, error: null };
          }
          if (
            filters[`is:resuelto_at`] === null &&
            state.logById.resuelto_at != null
          ) {
            return { data: null, error: null };
          }
          return { data: { ...state.logById }, error: null };
        }
        if (filters.resultado === "retenido" && filters[`is:resuelto_at`] === null) {
          if (state.retenidoPendiente) {
            return { data: state.retenidoPendiente, error: null };
          }
          return { data: null, error: null };
        }
        if (filters.resultado === "denegado") {
          const found = state.logs.find(
            (l) =>
              l.resultado === "denegado" &&
              l.motivo === filters.motivo &&
              l.referido_id === (filters.referido_id || "invitado-1"),
          );
          return { data: found ? { id: "log-d" } : null, error: null };
        }
        return { data: null, error: null };
      },
    };
    return chain;
  }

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
                const row = state.cupos.find((c) => c[col] === val || c.id === val);
                if (row) Object.assign(row, patch);
                return Promise.resolve({ error: null });
              },
            };
          },
        };
      }
      if (table === "profiles") {
        return {
          select() {
            return {
              eq(col, val) {
                if (col === "id" && val === "invitado-1") {
                  return {
                    eq() {
                      return {
                        select() {
                          return {
                            maybeSingle: async () => ({
                              data: state.referido.referido_premiado
                                ? {
                                    referido_por: state.referido.referido_por,
                                  }
                                : null,
                              error: null,
                            }),
                          };
                        },
                        then(resolve) {
                          return resolve({ error: null });
                        },
                      };
                    },
                    maybeSingle: async () => ({
                      data: { ...state.referido },
                      error: null,
                    }),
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
                  state.referido = { ...state.referido, ...patch };
                  return {
                    eq() {
                      return {
                        select() {
                          return {
                            maybeSingle: async () => {
                              if (patch.referido_premiado === true) {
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
                            data: null,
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
                eq(c, v) {
                  filters[c] = v;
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
            return logSelectChain({});
          },
          update(patch) {
            return {
              eq(col, val) {
                if (col === "id" && state.logById?.id === val) {
                  state.logById = { ...state.logById, ...patch };
                }
                const chain = {
                  eq() {
                    return chain;
                  },
                  is() {
                    return chain;
                  },
                  select() {
                    return {
                      maybeSingle: async () => ({
                        data: state.logById
                          ? { referido_id: state.logById.referido_id }
                          : { referido_id: "invitado-1" },
                        error: null,
                      }),
                    };
                  },
                  then(resolve) {
                    return resolve({ error: null });
                  },
                };
                return chain;
              },
            };
          },
        };
      }

      if (table === "email_logs") {
        return {
          select() {
            return {
              eq() {
                return {
                  eq() {
                    return {
                      eq() {
                        return {
                          limit() {
                            return {
                              maybeSingle: async () => ({
                                data: null,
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
          },
          insert: async () => ({ error: null }),
        };
      }

      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      };
    },
  };
}

describe("decideReferidoAntifraud", () => {
  it("huella de tarjeta → retenido", () => {
    const d = decideReferidoAntifraud({
      card_fingerprint: true,
      registro_ip: false,
      telefono: false,
      senales: [SENAL_CARD],
    });
    expect(d.action).toBe("retain");
    expect(d.motivo).toBe(MOTIVO_ANTIFRAUDE_TARJETA);
  });

  it("IP + teléfono → retenido", () => {
    const d = decideReferidoAntifraud({
      card_fingerprint: false,
      registro_ip: true,
      telefono: true,
      senales: [SENAL_IP, SENAL_TELEFONO],
    });
    expect(d.action).toBe("retain");
    expect(d.motivo).toBe(MOTIVO_ANTIFRAUDE_IP_TELEFONO);
  });

  it("solo IP → concede con nota", () => {
    const d = decideReferidoAntifraud({
      card_fingerprint: false,
      registro_ip: true,
      telefono: false,
    });
    expect(d.action).toBe("grant_with_note");
    expect(d.senales).toEqual([SENAL_IP]);
  });

  it("ninguna señal → concede", () => {
    const d = decideReferidoAntifraud({
      card_fingerprint: false,
      registro_ip: false,
      telefono: false,
    });
    expect(d.action).toBe("grant");
    expect(d.senales).toEqual([]);
  });
});

describe("extractCardFingerprint / teléfono", () => {
  it("extrae fingerprint del charge", () => {
    expect(
      extractCardFingerprint({
        payment_method_details: { card: { fingerprint: "fp_abc" } },
      }),
    ).toBe("fp_abc");
  });

  it("normaliza teléfonos para match", () => {
    expect(telefonoDigitsForMatch("+34 612 345 678")).toBe("34612345678");
    expect(telefonoDigitsForMatch("612345678")).toBe("612345678");
  });
});

describe("rewardReferidorPrimeraReserva antifraude", () => {
  beforeEach(() => {
    vi.mocked(collectReferidoAntifraudSignals).mockReset();
    vi.mocked(notifySoporteReferidoRetenido).mockClear();
  });

  it("coincide huella → retenido sin marcar referido_premiado", async () => {
    vi.mocked(collectReferidoAntifraudSignals).mockResolvedValue({
      card_fingerprint: true,
      registro_ip: false,
      telefono: false,
      senales: [SENAL_CARD],
    });
    const sb = makeSupabase();
    const r = await rewardReferidorPrimeraReserva("invitado-1", sb, {
      bookingId: "bk-1",
      now: AFTER_72H,
    });
    expect(r.rewarded).toBe(false);
    expect(r.reason).toBe("retenido");
    expect(r.motivo).toBe(MOTIVO_ANTIFRAUDE_TARJETA);
    expect(sb.state.referido.referido_premiado).toBe(false);
    expect(sb.state.logs[0].resultado).toBe("retenido");
    expect(notifySoporteReferidoRetenido).toHaveBeenCalled();
  });

  it("IP + teléfono → retenido", async () => {
    vi.mocked(collectReferidoAntifraudSignals).mockResolvedValue({
      card_fingerprint: false,
      registro_ip: true,
      telefono: true,
      senales: [SENAL_IP, SENAL_TELEFONO],
    });
    const sb = makeSupabase();
    const r = await rewardReferidorPrimeraReserva("invitado-1", sb, {
      bookingId: "bk-1",
      now: AFTER_72H,
    });
    expect(r.reason).toBe("retenido");
    expect(r.motivo).toBe(MOTIVO_ANTIFRAUDE_IP_TELEFONO);
    expect(sb.state.referido.referido_premiado).toBe(false);
  });

  it("solo IP → concede y anota señal", async () => {
    vi.mocked(collectReferidoAntifraudSignals).mockResolvedValue({
      card_fingerprint: false,
      registro_ip: true,
      telefono: false,
      senales: [SENAL_IP],
    });
    const sb = makeSupabase();
    const r = await rewardReferidorPrimeraReserva("invitado-1", sb, {
      bookingId: "bk-1",
      now: AFTER_72H,
    });
    expect(r.rewarded).toBe(true);
    expect(sb.state.referido.referido_premiado).toBe(true);
    expect(sb.state.logs[0]).toMatchObject({
      resultado: "concedido",
      motivo: MOTIVO_CONCEDIDO,
      senales: [SENAL_IP],
    });
  });

  it("ninguna señal → concede limpio", async () => {
    vi.mocked(collectReferidoAntifraudSignals).mockResolvedValue({
      card_fingerprint: false,
      registro_ip: false,
      telefono: false,
      senales: [],
    });
    const sb = makeSupabase();
    const r = await rewardReferidorPrimeraReserva("invitado-1", sb, {
      bookingId: "bk-1",
      now: AFTER_72H,
    });
    expect(r.rewarded).toBe(true);
    expect(sb.state.logs[0].senales == null || sb.state.logs[0].senales === null).toBe(
      true,
    );
  });

  it("idempotencia: ya retenido pendiente → no duplica", async () => {
    const sb = makeSupabase({
      retenidoPendiente: {
        id: "ret-1",
        booking_id: "bk-1",
        motivo: MOTIVO_ANTIFRAUDE_TARJETA,
      },
    });
    const r = await rewardReferidorPrimeraReserva("invitado-1", sb, {
      bookingId: "bk-1",
      now: AFTER_72H,
    });
    expect(r.reason).toBe("retenido");
    expect(sb.state.logs).toHaveLength(0);
    expect(collectReferidoAntifraudSignals).not.toHaveBeenCalled();
  });
});

describe("resolver retenido", () => {
  it("conceder aplica premio", async () => {
    const sb = makeSupabase({
      logById: {
        id: "ret-1",
        referido_id: "invitado-1",
        referidor_id: "referidor-1",
        booking_id: "bk-1",
        resultado: "retenido",
        motivo: MOTIVO_ANTIFRAUDE_TARJETA,
        senales: [SENAL_CARD],
        resuelto_at: null,
      },
    });
    const r = await resolverPremioRetenidoConceder(sb, "ret-1", "admin-1", {
      now: AFTER_72H,
    });
    expect(r.ok).toBe(true);
    expect(sb.state.referido.referido_premiado).toBe(true);
    expect(sb.state.logs.some((l) => l.resultado === "concedido")).toBe(true);
  });

  it("conceder respeta tope anual", async () => {
    const sb = makeSupabase({
      concedidos12m: REFERIDO_TOPE_ANUAL,
      logById: {
        id: "ret-1",
        referido_id: "invitado-1",
        referidor_id: "referidor-1",
        booking_id: "bk-1",
        resultado: "retenido",
        motivo: MOTIVO_ANTIFRAUDE_TARJETA,
        resuelto_at: null,
      },
    });
    const r = await resolverPremioRetenidoConceder(sb, "ret-1", "admin-1", {
      now: AFTER_72H,
    });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe(MOTIVO_TOPE_ANUAL);
    expect(sb.state.referido.referido_premiado).toBe(false);
  });

  it("denegar cierra el caso", async () => {
    const sb = makeSupabase({
      logById: {
        id: "ret-1",
        referido_id: "invitado-1",
        referidor_id: "referidor-1",
        booking_id: "bk-1",
        resultado: "retenido",
        motivo: MOTIVO_ANTIFRAUDE_TARJETA,
        resuelto_at: null,
      },
    });
    const r = await resolverPremioRetenidoDenegar(sb, "ret-1", "admin-1");
    expect(r.ok).toBe(true);
    expect(sb.state.logById.resultado).toBe("denegado");
    expect(sb.state.logById.resolucion).toBe("denegado");
    expect(sb.state.logById.resuelto_por).toBe("admin-1");
    expect(sb.state.referido.premio_denegado_motivo).toBe(
      "antifraude_denegado_manual",
    );
  });
});

describe("migración y wiring", () => {
  it("migración sin GRANT a authenticated", () => {
    const migration = readFileSync(
      join(
        process.cwd(),
        "supabase/migrations/20261213230000_referidos_antifraude.sql",
      ),
      "utf8",
    );
    expect(migration).toMatch(/user_card_fingerprints/);
    expect(migration).toMatch(/retenido/);
    expect(migration).toMatch(/resuelto_por/);
    expect(migration).toMatch(/DELETE FROM public\.user_card_fingerprints/);
    expect(migration).toMatch(/ip_address = NULL/);
    expect(migration).not.toMatch(/\bGRANT\s+(SELECT|ALL|INSERT|UPDATE|DELETE)\b/i);
    expect(migration).not.toMatch(/TO\s+authenticated/i);
  });

  it("admin API y tab existen", () => {
    expect(
      readFileSync(
        join(process.cwd(), "app/api/admin/referidos-retenidos/route.js"),
        "utf8",
      ),
    ).toMatch(/getAdminUser/);
    expect(
      readFileSync(
        join(
          process.cwd(),
          "app/api/admin/referidos-retenidos/[id]/conceder/route.js",
        ),
        "utf8",
      ),
    ).toMatch(/resolverPremioRetenidoConceder/);
    expect(
      readFileSync(
        join(process.cwd(), "app/[lang]/admin/page.js"),
        "utf8",
      ),
    ).toMatch(/referidos-retenidos/);
  });
});
