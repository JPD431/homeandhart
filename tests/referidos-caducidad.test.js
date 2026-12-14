import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("server-only", () => ({}));

vi.mock("@/app/lib/send-platform-email", () => ({
  sendPlatformEmail: vi.fn(async () => ({ ok: true, status: 200 })),
}));

vi.mock("@/app/lib/email-sequence-recipients", () => ({
  isExcludedFromUserEmailSequences: () => false,
}));

import { sendPlatformEmail } from "@/app/lib/send-platform-email";
import {
  caducaAtDesde,
  REFERIDO_CUPO_MESES,
  grantReferidoCupo,
  consumeReferidoCupoFifo,
  restoreReferidoCupoOnCancel,
  expireReferidoCupo,
} from "@/app/lib/referido-cupos";
import {
  claimReservaSinComision,
  discardSinComisionClaim,
} from "@/app/lib/sin-comision-claim";
import { restaurarReservaSinComisionClienteCancel } from "@/app/lib/devolver-sin-comision-cancel";
import { runReferidosCuposCaducidadCron } from "@/app/lib/cron/referidos-cupos-caducidad";
import { applyPremioReferidor } from "@/app/lib/referidos";

function monthsApart(aIso, bIso) {
  const a = new Date(aIso);
  const b = new Date(bIso);
  return (
    (b.getUTCFullYear() - a.getUTCFullYear()) * 12 +
    (b.getUTCMonth() - a.getUTCMonth())
  );
}

function makeCuposSupabase(initial = {}) {
  const state = {
    cupos: [...(initial.cupos || [])],
    claims: { ...(initial.claims || {}) },
    counters: {
      reservas_sin_comision_cliente:
        initial.reservas_sin_comision_cliente ?? 3,
      reservas_sin_comision_proveedor:
        initial.reservas_sin_comision_proveedor ?? 3,
      ...(initial.counters || {}),
    },
    siblings: initial.siblings || [],
    rpcCalls: [],
  };

  const api = {
    state,
    async rpc(name, args = {}) {
      state.rpcCalls.push({ name, args });
      if (name === "grant_referido_cupo") {
        const tipo = args.p_tipo;
        if (tipo === "cliente" || tipo === "proveedor") {
          const col =
            tipo === "proveedor"
              ? "reservas_sin_comision_proveedor"
              : "reservas_sin_comision_cliente";
          state.counters[col] = (Number(state.counters[col]) || 0) + 1;
        }
        const id = `cupo-${state.cupos.length + 1}`;
        const concedido = new Date(args.p_concedido_at || Date.now());
        const caduca = caducaAtDesde(concedido);
        state.cupos.push({
          id,
          referidor_id: args.p_referidor_id,
          log_id: args.p_log_id,
          tipo,
          origen: args.p_origen || "referido",
          concedido_at: concedido.toISOString(),
          caduca_at: caduca.toISOString(),
          estado: "disponible",
          booking_id: null,
          claim_key: null,
          aviso30_at: null,
          usado_at: null,
          caducado_at: null,
        });
        return { data: id, error: null };
      }
      if (name === "consume_referido_cupo_fifo") {
        if (args.p_claim_key) {
          const existing = state.cupos.find(
            (c) =>
              c.claim_key === args.p_claim_key &&
              c.referidor_id === args.p_referidor_id &&
              (c.estado === "usado" || c.estado === "caducado"),
          );
          if (existing) {
            if (args.p_booking_id && !existing.booking_id) {
              existing.booking_id = args.p_booking_id;
            }
            return { data: existing.id, error: null };
          }
        }
        const now = Date.now();
        const disponible = state.cupos
          .filter(
            (c) =>
              c.referidor_id === args.p_referidor_id &&
              c.tipo === args.p_tipo &&
              c.estado === "disponible" &&
              Date.parse(c.caduca_at) > now,
          )
          .sort(
            (a, b) =>
              Date.parse(a.caduca_at) - Date.parse(b.caduca_at) ||
              Date.parse(a.concedido_at) - Date.parse(b.concedido_at),
          );
        const pick = disponible[0];
        if (!pick) return { data: null, error: null };
        pick.estado = "usado";
        pick.usado_at = new Date().toISOString();
        pick.booking_id = args.p_booking_id || null;
        pick.claim_key = args.p_claim_key || null;
        return { data: pick.id, error: null };
      }
      if (name === "restore_referido_cupo_on_cancel") {
        let row =
          (args.p_booking_id &&
            state.cupos.find(
              (c) => c.booking_id === args.p_booking_id && c.estado === "usado",
            )) ||
          (args.p_claim_key &&
            state.cupos.find(
              (c) => c.claim_key === args.p_claim_key && c.estado === "usado",
            ));
        if (!row) return { data: "not_found", error: null };
        if (Date.parse(row.caduca_at) <= Date.now()) {
          row.estado = "caducado";
          row.caducado_at = new Date().toISOString();
          row.booking_id = null;
          row.usado_at = null;
          row.claim_key = null;
          return { data: "expired", error: null };
        }
        row.estado = "disponible";
        row.booking_id = null;
        row.usado_at = null;
        row.claim_key = null;
        return { data: "reopened", error: null };
      }
      if (name === "expire_referido_cupo") {
        const row = state.cupos.find((c) => c.id === args.p_cupo_id);
        if (!row || row.estado !== "disponible") {
          return { data: false, error: null };
        }
        if (Date.parse(row.caduca_at) > Date.now()) {
          return { data: false, error: null };
        }
        row.estado = "caducado";
        row.caducado_at = new Date().toISOString();
        const col =
          row.tipo === "proveedor"
            ? "reservas_sin_comision_proveedor"
            : "reservas_sin_comision_cliente";
        state.counters[col] = Math.max(0, (Number(state.counters[col]) || 0) - 1);
        return { data: true, error: null };
      }
      if (name === "claim_reserva_sin_comision") {
        const key = args.p_idempotency_key;
        if (state.claims[key] != null) {
          return { data: state.claims[key], error: null };
        }
        const col =
          args.p_role === "proveedor"
            ? "reservas_sin_comision_proveedor"
            : "reservas_sin_comision_cliente";
        if ((Number(state.counters[col]) || 0) <= 0) {
          state.claims[key] = false;
          return { data: false, error: null };
        }
        state.counters[col] -= 1;
        state.claims[key] = true;
        return { data: true, error: null };
      }
      if (name === "release_reserva_sin_comision") {
        const key = args.p_idempotency_key;
        const applied = state.claims[key];
        if (applied == null) return { data: false, error: null };
        delete state.claims[key];
        if (applied) {
          // role unknown from key alone — tests use cliente key
          state.counters.reservas_sin_comision_cliente += 1;
        }
        return { data: applied === true, error: null };
      }
      if (name === "discard_sin_comision_claim") {
        const key = args.p_idempotency_key;
        if (state.claims[key] == null) return { data: false, error: null };
        delete state.claims[key];
        return { data: true, error: null };
      }
      return { data: null, error: null };
    },
    from(table) {
      if (table === "bookings") {
        return {
          select() {
            return {
              eq() {
                return {
                  eq() {
                    return {
                      neq: async () => ({
                        data: state.siblings,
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
      if (table === "referido_cupos") {
        return {
          select() {
            const filters = {};
            const chain = {
              eq(c, v) {
                filters[c] = v;
                return chain;
              },
              is(c, v) {
                filters[`is:${c}`] = v;
                return chain;
              },
              lt(c, v) {
                filters[`lt:${c}`] = v;
                return chain;
              },
              gte(c, v) {
                filters[`gte:${c}`] = v;
                return chain;
              },
              lte(c, v) {
                filters[`lte:${c}`] = v;
                return chain;
              },
              order() {
                return chain;
              },
              limit(n) {
                filters.limit = n;
                return chain.then
                  ? chain
                  : {
                      ...chain,
                      then(resolve) {
                        return resolve(this._exec());
                      },
                      _exec() {
                        let rows = [...state.cupos];
                        if (filters.estado) {
                          rows = rows.filter((r) => r.estado === filters.estado);
                        }
                        if (filters[`is:aviso30_at`] === null) {
                          rows = rows.filter((r) => r.aviso30_at == null);
                        }
                        if (filters[`lt:caduca_at`]) {
                          rows = rows.filter(
                            (r) =>
                              Date.parse(r.caduca_at) <
                              Date.parse(filters[`lt:caduca_at`]),
                          );
                        }
                        if (filters[`gte:caduca_at`]) {
                          rows = rows.filter(
                            (r) =>
                              Date.parse(r.caduca_at) >=
                              Date.parse(filters[`gte:caduca_at`]),
                          );
                        }
                        if (filters[`lte:caduca_at`]) {
                          rows = rows.filter(
                            (r) =>
                              Date.parse(r.caduca_at) <=
                              Date.parse(filters[`lte:caduca_at`]),
                          );
                        }
                        rows.sort(
                          (a, b) =>
                            Date.parse(a.caduca_at) - Date.parse(b.caduca_at),
                        );
                        if (filters.limit) rows = rows.slice(0, filters.limit);
                        return { data: rows, error: null };
                      },
                    };
              },
              then(resolve) {
                const lim = this.limit ? this : chain;
                void lim;
                let rows = [...state.cupos];
                if (filters.estado) {
                  rows = rows.filter((r) => r.estado === filters.estado);
                }
                if (filters[`lt:caduca_at`]) {
                  rows = rows.filter(
                    (r) =>
                      Date.parse(r.caduca_at) <
                      Date.parse(filters[`lt:caduca_at`]),
                  );
                }
                return resolve({ data: rows, error: null });
              },
            };
            // Make await select().eq().lt().limit() work
            const wrap = (obj) => {
              const p = Promise.resolve().then(() => {
                let rows = [...state.cupos];
                if (filters.estado) {
                  rows = rows.filter((r) => r.estado === filters.estado);
                }
                if (filters[`is:aviso30_at`] === null) {
                  rows = rows.filter((r) => r.aviso30_at == null);
                }
                if (filters[`lt:caduca_at`]) {
                  rows = rows.filter(
                    (r) =>
                      Date.parse(r.caduca_at) <
                      Date.parse(filters[`lt:caduca_at`]),
                  );
                }
                if (filters[`gte:caduca_at`]) {
                  rows = rows.filter(
                    (r) =>
                      Date.parse(r.caduca_at) >=
                      Date.parse(filters[`gte:caduca_at`]),
                  );
                }
                if (filters[`lte:caduca_at`]) {
                  rows = rows.filter(
                    (r) =>
                      Date.parse(r.caduca_at) <=
                      Date.parse(filters[`lte:caduca_at`]),
                  );
                }
                rows.sort(
                  (a, b) => Date.parse(a.caduca_at) - Date.parse(b.caduca_at),
                );
                if (filters.limit) rows = rows.slice(0, filters.limit);
                return { data: rows, error: null };
              });
              return Object.assign(p, obj);
            };
            const build = () => {
              const methods = {
                eq(c, v) {
                  filters[c] = v;
                  return wrap(methods);
                },
                is(c, v) {
                  filters[`is:${c}`] = v;
                  return wrap(methods);
                },
                lt(c, v) {
                  filters[`lt:${c}`] = v;
                  return wrap(methods);
                },
                gte(c, v) {
                  filters[`gte:${c}`] = v;
                  return wrap(methods);
                },
                lte(c, v) {
                  filters[`lte:${c}`] = v;
                  return wrap(methods);
                },
                order() {
                  return wrap(methods);
                },
                limit(n) {
                  filters.limit = n;
                  return wrap(methods);
                },
              };
              return wrap(methods);
            };
            return build();
          },
          update(patch) {
            return {
              eq(col, val) {
                const chain = {
                  eq(c2, v2) {
                    filtersExtra[c2] = v2;
                    return chain;
                  },
                  is(c2, v2) {
                    filtersExtra[`is:${c2}`] = v2;
                    return chain;
                  },
                  select() {
                    return {
                      maybeSingle: async () => {
                        const row = state.cupos.find((c) => c.id === val);
                        if (!row) return { data: null, error: null };
                        if (
                          filtersExtra.estado &&
                          row.estado !== filtersExtra.estado
                        ) {
                          return { data: null, error: null };
                        }
                        if (
                          filtersExtra[`is:aviso30_at`] === null &&
                          row.aviso30_at != null
                        ) {
                          return { data: null, error: null };
                        }
                        Object.assign(row, patch);
                        return { data: { id: row.id }, error: null };
                      },
                    };
                  },
                  then(resolve) {
                    const row = state.cupos.find((c) => c.id === val);
                    if (row) Object.assign(row, patch);
                    return resolve({ error: null });
                  },
                };
                const filtersExtra = {};
                const row = state.cupos.find((c) => c[col] === val || c.id === val);
                if (row && Object.keys(patch).length) {
                  // defer until terminal
                }
                void row;
                return chain;
              },
            };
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
  return api;
}

describe("caducaAtDesde", () => {
  it("suma 6 meses", () => {
    const from = Date.parse("2026-01-15T00:00:00.000Z");
    const caduca = caducaAtDesde(from);
    expect(monthsApart(from, caduca.toISOString())).toBe(REFERIDO_CUPO_MESES);
  });
});

describe("grantReferidoCupo / applyPremio", () => {
  it("concesión crea fila con caduca_at +6 meses y suma contador", async () => {
    const sb = makeCuposSupabase({ reservas_sin_comision_cliente: 3 });
    const id = await grantReferidoCupo(sb, {
      referidorId: "ref-1",
      tipo: "cliente",
      concedidoAt: "2026-01-10T12:00:00.000Z",
    });
    expect(id).toBe("cupo-1");
    expect(sb.state.counters.reservas_sin_comision_cliente).toBe(4);
    expect(sb.state.cupos).toHaveLength(1);
    expect(monthsApart("2026-01-10T12:00:00.000Z", sb.state.cupos[0].caduca_at)).toBe(
      6,
    );
  });

  it("applyPremioReferidor concede cupo vía grant", async () => {
    const sb = makeCuposSupabase();
    sb.state.referido = {
      referido_por: "ref-1",
      referido_premiado: false,
    };
    sb.state.referidor = {
      id: "ref-1",
      role: "cliente",
      reservas_sin_comision_cliente: 3,
      reservas_sin_comision_proveedor: 3,
      referidos_count: 0,
    };
    // Minimal from() for applyPremio
    const baseFrom = sb.from.bind(sb);
    sb.from = (table) => {
      if (table === "profiles") {
        return {
          update(patch) {
            return {
              eq(col, val) {
                if (col === "id" && val === "inv-1") {
                  Object.assign(sb.state.referido, patch);
                  return {
                    eq() {
                      return {
                        select() {
                          return {
                            maybeSingle: async () => ({
                              data: sb.state.referido.referido_premiado
                                ? { referido_por: "ref-1" }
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
                    select() {
                      return {
                        maybeSingle: async () => ({
                          data: { referido_por: "ref-1" },
                          error: null,
                        }),
                      };
                    },
                    then(resolve) {
                      return resolve({ error: null });
                    },
                  };
                }
                if (col === "id" && val === "ref-1") {
                  Object.assign(sb.state.referidor, patch);
                  return Promise.resolve({ error: null });
                }
                return Promise.resolve({ error: null });
              },
            };
          },
          select() {
            return {
              eq(col, val) {
                if (val === "inv-1") {
                  return {
                    eq() {
                      return {
                        select() {
                          return {
                            maybeSingle: async () => ({
                              data: { referido_por: "ref-1" },
                              error: null,
                            }),
                          };
                        },
                      };
                    },
                    maybeSingle: async () => ({
                      data: { ...sb.state.referido },
                      error: null,
                    }),
                    select() {
                      return {
                        maybeSingle: async () => ({
                          data: { referido_por: "ref-1" },
                          error: null,
                        }),
                      };
                    },
                  };
                }
                if (val === "ref-1") {
                  return {
                    maybeSingle: async () => ({
                      data: { ...sb.state.referidor },
                      error: null,
                    }),
                  };
                }
                return {
                  maybeSingle: async () => ({ data: null, error: null }),
                };
              },
            };
          },
        };
      }
      if (table === "referidos_premios_log") {
        return {
          insert(row) {
            sb.state.logs = sb.state.logs || [];
            sb.state.logs.push(row);
            return {
              select() {
                return {
                  maybeSingle: async () => ({
                    data: { id: `log-${sb.state.logs.length}` },
                    error: null,
                  }),
                };
              },
            };
          },
        };
      }
      if (table === "bookings") {
        return {
          select() {
            return {
              eq() {
                return {
                  in() {
                    return {
                      limit() {
                        return Promise.resolve({ data: [], error: null });
                      },
                    };
                  },
                };
              },
            };
          },
        };
      }
      if (table === "referido_cupos") {
        return {
          update(patch) {
            return {
              eq(col, val) {
                const cupo = sb.state.cupos.find((c) => c.id === val);
                if (cupo) Object.assign(cupo, patch);
                return Promise.resolve({ error: null });
              },
            };
          },
        };
      }
      return baseFrom(table);
    };

    const r = await applyPremioReferidor(sb, {
      referidoUserId: "inv-1",
      referidorId: "ref-1",
      bookingId: "bk-1",
    });
    expect(r.rewarded).toBe(true);
    expect(r.cupoId).toBeTruthy();
    expect(r.tipoCupo).toBe("descuento_alojamiento");
    expect(sb.state.cupos).toHaveLength(1);
    expect(sb.state.cupos[0].tipo).toBe("descuento_alojamiento");
    // Cliente sin historial mascotas/niños: descuento, no contador sin comisión
    expect(sb.state.counters.reservas_sin_comision_cliente).toBe(3);
  });
});

describe("FIFO consume", () => {
  it("consume el de caduca_at más próxima", async () => {
    const sb = makeCuposSupabase({
      cupos: [
        {
          id: "c-late",
          referidor_id: "u1",
          tipo: "cliente",
          concedido_at: "2026-01-01T00:00:00.000Z",
          caduca_at: "2027-09-01T00:00:00.000Z",
          estado: "disponible",
        },
        {
          id: "c-soon",
          referidor_id: "u1",
          tipo: "cliente",
          concedido_at: "2026-02-01T00:00:00.000Z",
          caduca_at: "2027-07-01T00:00:00.000Z",
          estado: "disponible",
        },
      ],
      reservas_sin_comision_cliente: 5,
    });
    const id = await consumeReferidoCupoFifo(sb, "u1", "cliente", {
      bookingId: "bk-1",
      claimKey: "key-1",
    });
    expect(id).toBe("c-soon");
    expect(sb.state.cupos.find((c) => c.id === "c-soon").estado).toBe("usado");
    expect(sb.state.cupos.find((c) => c.id === "c-late").estado).toBe(
      "disponible",
    );
  });

  it("sin fila de ledger no falla", async () => {
    const sb = makeCuposSupabase({ cupos: [], reservas_sin_comision_cliente: 2 });
    const id = await consumeReferidoCupoFifo(sb, "u1", "cliente", {
      bookingId: "bk-1",
      claimKey: "key-w",
    });
    expect(id).toBeNull();
  });

  it("claim exitoso marca FIFO si hay cupo", async () => {
    const sb = makeCuposSupabase({
      cupos: [
        {
          id: "c1",
          referidor_id: "u1",
          tipo: "cliente",
          concedido_at: "2026-01-01T00:00:00.000Z",
          caduca_at: "2027-08-01T00:00:00.000Z",
          estado: "disponible",
        },
      ],
      reservas_sin_comision_cliente: 4,
    });
    const applied = await claimReservaSinComision(
      sb,
      "u1",
      "cliente",
      "sin-comision:cliente:grupo:g1",
      { bookingId: "bk-9" },
    );
    expect(applied).toBe(true);
    expect(sb.state.cupos[0].estado).toBe("usado");
    expect(sb.state.cupos[0].booking_id).toBe("bk-9");
  });
});

describe("restauración", () => {
  it("reabre la misma fila usado", async () => {
    const sb = makeCuposSupabase({
      cupos: [
        {
          id: "c1",
          referidor_id: "u1",
          tipo: "cliente",
          concedido_at: "2026-01-01T00:00:00.000Z",
          caduca_at: "2027-12-01T00:00:00.000Z",
          estado: "usado",
          booking_id: "b1",
          claim_key: "sin-comision:cliente:grupo:g1",
          usado_at: "2026-03-01T00:00:00.000Z",
        },
      ],
      claims: { "sin-comision:cliente:grupo:g1": true },
      reservas_sin_comision_cliente: 2,
    });
    const r = await restaurarReservaSinComisionClienteCancel(sb, {
      id: "b1",
      cliente_sin_comision: true,
      grupo_reserva: "g1",
    });
    expect(r.restored).toBe(true);
    expect(sb.state.cupos[0].estado).toBe("disponible");
    expect(sb.state.cupos[0].booking_id).toBeNull();
    expect(sb.state.counters.reservas_sin_comision_cliente).toBe(3);
  });

  it("fila caducada no suma contador", async () => {
    const sb = makeCuposSupabase({
      cupos: [
        {
          id: "c1",
          referidor_id: "u1",
          tipo: "cliente",
          concedido_at: "2025-01-01T00:00:00.000Z",
          caduca_at: "2025-07-01T00:00:00.000Z",
          estado: "usado",
          booking_id: "b1",
          claim_key: "sin-comision:cliente:grupo:g2",
        },
      ],
      claims: { "sin-comision:cliente:grupo:g2": true },
      reservas_sin_comision_cliente: 2,
    });
    const r = await restaurarReservaSinComisionClienteCancel(sb, {
      id: "b1",
      cliente_sin_comision: true,
      grupo_reserva: "g2",
    });
    expect(r.restored).toBe(false);
    expect(r.reason).toBe("cupo_caducado");
    expect(sb.state.cupos[0].estado).toBe("caducado");
    expect(sb.state.counters.reservas_sin_comision_cliente).toBe(2);
    expect(sb.state.claims["sin-comision:cliente:grupo:g2"]).toBeUndefined();
  });
});

describe("cron caducidad y aviso", () => {
  beforeEach(() => {
    sendPlatformEmail.mockClear();
  });

  it("caduca y no baja el contador de 0", async () => {
    const past = new Date(Date.now() - 86400000).toISOString();
    const sb = makeCuposSupabase({
      cupos: [
        {
          id: "c-exp",
          referidor_id: "u1",
          tipo: "cliente",
          concedido_at: "2025-01-01T00:00:00.000Z",
          caduca_at: past,
          estado: "disponible",
          aviso30_at: null,
        },
      ],
      reservas_sin_comision_cliente: 0,
    });
    const stats = await runReferidosCuposCaducidadCron({
      supabaseAdmin: sb,
      now: Date.now(),
    });
    expect(stats.expired).toBe(1);
    expect(sb.state.cupos[0].estado).toBe("caducado");
    expect(sb.state.counters.reservas_sin_comision_cliente).toBe(0);
  });

  it("aviso 30 días no duplica", async () => {
    const in20 = new Date(Date.now() + 20 * 86400000).toISOString();
    const sb = makeCuposSupabase({
      cupos: [
        {
          id: "c-warn",
          referidor_id: "u1",
          tipo: "cliente",
          concedido_at: "2026-01-01T00:00:00.000Z",
          caduca_at: in20,
          estado: "disponible",
          aviso30_at: null,
        },
      ],
    });
    const s1 = await runReferidosCuposCaducidadCron({
      supabaseAdmin: sb,
      now: Date.now(),
    });
    expect(s1.avisos).toBe(1);
    expect(sendPlatformEmail).toHaveBeenCalledTimes(1);
    expect(sb.state.cupos[0].aviso30_at).toBeTruthy();

    const s2 = await runReferidosCuposCaducidadCron({
      supabaseAdmin: sb,
      now: Date.now(),
    });
    expect(s2.avisos).toBe(0);
    expect(sendPlatformEmail).toHaveBeenCalledTimes(1);
  });
});

describe("migración y wiring", () => {
  it("migración sin GRANT a authenticated y con delete cupos", () => {
    const migration = readFileSync(
      join(
        process.cwd(),
        "supabase/migrations/20261213240000_referidos_caducidad.sql",
      ),
      "utf8",
    );
    expect(migration).toMatch(/referido_cupos/);
    expect(migration).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(migration).toMatch(/DELETE FROM public\.referido_cupos/);
    expect(migration).not.toMatch(/documentos_completos/);
    expect(migration).not.toMatch(/\bGRANT\s+(SELECT|ALL|INSERT|UPDATE|DELETE)\b/i);
    expect(migration).not.toMatch(/TO\s+authenticated/i);
  });

  it("cron diario cablea referidos-cupos-caducidad", () => {
    const diario = readFileSync(
      join(process.cwd(), "app/lib/cron/diario.js"),
      "utf8",
    );
    expect(diario).toMatch(/referidos-cupos-caducidad/);
    expect(diario).toMatch(/runReferidosCuposCaducidadCron/);
  });
});

describe("restoreReferidoCupoOnCancel / discard helpers", () => {
  it("restore expired y discard claim", async () => {
    const sb = makeCuposSupabase({
      cupos: [
        {
          id: "c1",
          referidor_id: "u1",
          tipo: "cliente",
          caduca_at: "2020-01-01T00:00:00.000Z",
          estado: "usado",
          booking_id: "b1",
          claim_key: "k1",
        },
      ],
      claims: { k1: true },
    });
    expect(await restoreReferidoCupoOnCancel(sb, { bookingId: "b1" })).toBe(
      "expired",
    );
    expect(await discardSinComisionClaim(sb, "k1")).toBe(true);
    expect(await expireReferidoCupo(sb, "missing")).toBe(false);
  });
});
