import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("server-only", () => ({}));

vi.mock("@/app/lib/send-platform-email", () => ({
  sendPlatformEmail: vi.fn(async () => ({ ok: true, status: 200 })),
}));

import {
  DESCUENTO_ALOJAMIENTO_EUR,
  DESCUENTO_ALOJAMIENTO_MIN_EUR,
  TIPO_DESCUENTO_ALOJAMIENTO,
  ORIGEN_BIENVENIDA,
  computeDescuentoAlojamientoAplicado,
  qualifiesForDescuentoAlojamiento,
  tarjetaTrasDescuento,
  ensureBienvenidaDescuentoAlojamiento,
  consumeDescuentoAlojamientoFifo,
  resolvePremioTipoParaReferidorCliente,
} from "@/app/lib/descuento-alojamiento";
import { resolveDescuentoAlojamientoApiUrl } from "@/app/lib/descuento-alojamiento-ui";
import {
  grantReferidoCupo,
  consumeReferidoCupoFifo,
  restoreReferidoCupoOnCancel,
  expireReferidoCupo,
  caducaAtDesde,
} from "@/app/lib/referido-cupos";

function makeDescuentoSupabase(initial = {}) {
  const state = {
    profiles: {
      ...(initial.profiles || {}),
    },
    cupos: [...(initial.cupos || [])],
    bookings: [...(initial.bookings || [])],
    fingerprints: [...(initial.fingerprints || [])],
    consents: [...(initial.consents || [])],
    rpcCalls: [],
  };

  function profileQuery(filters = {}) {
    let rows = Object.values(state.profiles);
    if (filters.id) rows = rows.filter((p) => p.id === filters.id);
    if (filters.inId) rows = rows.filter((p) => filters.inId.includes(p.id));
    if (filters.bienvenidaNotNull) {
      rows = rows.filter((p) => p.descuento_alojamiento_bienvenida_at != null);
    }
    return rows;
  }

  const api = {
    state,
    from(table) {
      if (table === "profiles") {
        const ctx = { filters: {}, updatePayload: null, claimNull: false };
        const builder = {
          select() {
            return builder;
          },
          eq(col, val) {
            if (col === "id") ctx.filters.id = val;
            if (col === "role") ctx.filters.role = val;
            return builder;
          },
          in(col, vals) {
            if (col === "id") ctx.filters.inId = vals;
            return builder;
          },
          not(col, op, val) {
            if (col === "descuento_alojamiento_bienvenida_at" && op === "is") {
              ctx.filters.bienvenidaNotNull = true;
            }
            return builder;
          },
          is(col, val) {
            if (col === "descuento_alojamiento_bienvenida_at" && val === null) {
              ctx.claimNull = true;
            }
            return builder;
          },
          update(payload) {
            ctx.updatePayload = payload;
            return builder;
          },
          limit() {
            return builder;
          },
          maybeSingle: async () => {
            if (ctx.updatePayload) {
              const p = state.profiles[ctx.filters.id];
              if (!p) return { data: null, error: null };
              if (
                ctx.claimNull &&
                p.descuento_alojamiento_bienvenida_at != null
              ) {
                return { data: null, error: null };
              }
              Object.assign(p, ctx.updatePayload);
              return { data: { id: p.id }, error: null };
            }
            const rows = profileQuery(ctx.filters);
            return { data: rows[0] || null, error: null };
          },
          then(resolve) {
            return Promise.resolve(
              resolve({ data: profileQuery(ctx.filters), error: null }),
            );
          },
        };
        return builder;
      }

      if (table === "bookings") {
        const ctx = { clienteId: null, verticals: null };
        const builder = {
          select() {
            return builder;
          },
          eq(col, val) {
            if (col === "cliente_id") ctx.clienteId = val;
            return builder;
          },
          in(col, vals) {
            if (col === "services.vertical") ctx.verticals = vals;
            return builder;
          },
          limit() {
            return builder;
          },
          then(resolve) {
            let rows = state.bookings.filter(
              (b) => !ctx.clienteId || b.cliente_id === ctx.clienteId,
            );
            if (ctx.verticals) {
              rows = rows.filter((b) =>
                ctx.verticals.includes(b.services?.vertical),
              );
            }
            return Promise.resolve(resolve({ data: rows, error: null }));
          },
        };
        return builder;
      }

      if (table === "user_card_fingerprints") {
        const ctx = { userId: null, fps: null, neqUser: null };
        const builder = {
          select() {
            return builder;
          },
          eq(col, val) {
            if (col === "user_id") ctx.userId = val;
            return builder;
          },
          in(col, vals) {
            if (col === "fingerprint") ctx.fps = vals;
            return builder;
          },
          neq(col, val) {
            if (col === "user_id") ctx.neqUser = val;
            return builder;
          },
          limit() {
            return builder;
          },
          then(resolve) {
            let rows = state.fingerprints;
            if (ctx.userId) rows = rows.filter((r) => r.user_id === ctx.userId);
            if (ctx.fps) rows = rows.filter((r) => ctx.fps.includes(r.fingerprint));
            if (ctx.neqUser) rows = rows.filter((r) => r.user_id !== ctx.neqUser);
            return Promise.resolve(resolve({ data: rows, error: null }));
          },
        };
        return builder;
      }

      if (table === "user_consents") {
        const ctx = {
          ip: null,
          neqUser: null,
          userId: null,
          source: null,
          notNullIp: false,
        };
        const builder = {
          select() {
            return builder;
          },
          eq(col, val) {
            if (col === "ip_address") ctx.ip = val;
            if (col === "source") ctx.source = val;
            if (col === "user_id") ctx.userId = val;
            return builder;
          },
          neq(col, val) {
            if (col === "user_id") ctx.neqUser = val;
            return builder;
          },
          not(col, op) {
            if (col === "ip_address" && op === "is") ctx.notNullIp = true;
            return builder;
          },
          order() {
            return builder;
          },
          limit() {
            return builder;
          },
          maybeSingle: async () => {
            let rows = state.consents;
            if (ctx.userId) rows = rows.filter((r) => r.user_id === ctx.userId);
            if (ctx.source) rows = rows.filter((r) => r.source === ctx.source);
            if (ctx.notNullIp) rows = rows.filter((r) => r.ip_address);
            return { data: rows[0] || null, error: null };
          },
          then(resolve) {
            let rows = state.consents;
            if (ctx.ip) rows = rows.filter((r) => r.ip_address === ctx.ip);
            if (ctx.source) rows = rows.filter((r) => r.source === ctx.source);
            if (ctx.neqUser) rows = rows.filter((r) => r.user_id !== ctx.neqUser);
            return Promise.resolve(resolve({ data: rows, error: null }));
          },
        };
        return builder;
      }

      if (table === "referido_cupos") {
        const ctx = {
          filters: {},
          orderAsc: true,
          updatePayload: null,
        };
        const builder = {
          select(_cols, opts) {
            ctx.countHead = opts?.head === true;
            return builder;
          },
          eq(col, val) {
            ctx.filters[col] = val;
            return builder;
          },
          gt(col, val) {
            ctx.filters[`gt_${col}`] = val;
            return builder;
          },
          order() {
            return builder;
          },
          limit() {
            return builder;
          },
          update(payload) {
            ctx.updatePayload = payload;
            return builder;
          },
          maybeSingle: async () => {
            const rows = state.cupos.filter((c) => {
              if (ctx.filters.referidor_id && c.referidor_id !== ctx.filters.referidor_id)
                return false;
              if (ctx.filters.tipo && c.tipo !== ctx.filters.tipo) return false;
              if (ctx.filters.estado && c.estado !== ctx.filters.estado) return false;
              if (
                ctx.filters.gt_caduca_at &&
                !(c.caduca_at > ctx.filters.gt_caduca_at)
              )
                return false;
              return true;
            });
            rows.sort((a, b) => String(a.caduca_at).localeCompare(String(b.caduca_at)));
            return { data: rows[0] || null, error: null };
          },
          then(resolve) {
            if (ctx.countHead) {
              const rows = state.cupos.filter((c) => {
                if (
                  ctx.filters.referidor_id &&
                  c.referidor_id !== ctx.filters.referidor_id
                )
                  return false;
                if (ctx.filters.tipo && c.tipo !== ctx.filters.tipo) return false;
                if (ctx.filters.estado && c.estado !== ctx.filters.estado)
                  return false;
                if (
                  ctx.filters.gt_caduca_at &&
                  !(c.caduca_at > ctx.filters.gt_caduca_at)
                )
                  return false;
                return true;
              });
              return Promise.resolve(
                resolve({ count: rows.length, error: null }),
              );
            }
            return Promise.resolve(resolve({ data: null, error: null }));
          },
        };
        return builder;
      }

      throw new Error(`unexpected table ${table}`);
    },
    async rpc(name, args = {}) {
      state.rpcCalls.push({ name, args });
      if (name === "grant_referido_cupo") {
        const id = `cupo-${state.cupos.length + 1}`;
        const concedido = new Date(args.p_concedido_at || Date.now());
        const caduca = caducaAtDesde(concedido);
        state.cupos.push({
          id,
          referidor_id: args.p_referidor_id,
          log_id: args.p_log_id,
          tipo: args.p_tipo,
          origen: args.p_origen || "referido",
          concedido_at: concedido.toISOString(),
          caduca_at: caduca.toISOString(),
          estado: "disponible",
          booking_id: null,
          claim_key: null,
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
              c.tipo === args.p_tipo &&
              (c.estado === "usado" || c.estado === "caducado"),
          );
          if (existing) {
            if (args.p_booking_id && !existing.booking_id) {
              existing.booking_id = args.p_booking_id;
            }
            return { data: existing.id, error: null };
          }
        }
        if (args.p_booking_id) {
          const byBooking = state.cupos.find(
            (c) =>
              c.booking_id === args.p_booking_id &&
              c.referidor_id === args.p_referidor_id &&
              c.tipo === args.p_tipo &&
              c.estado === "usado",
          );
          if (byBooking) return { data: byBooking.id, error: null };
        }
        const available = state.cupos
          .filter(
            (c) =>
              c.referidor_id === args.p_referidor_id &&
              c.tipo === args.p_tipo &&
              c.estado === "disponible" &&
              new Date(c.caduca_at) > new Date(),
          )
          .sort((a, b) => String(a.caduca_at).localeCompare(String(b.caduca_at)));
        const cupo = available[0];
        if (!cupo) return { data: null, error: null };
        cupo.estado = "usado";
        cupo.usado_at = new Date().toISOString();
        cupo.booking_id = args.p_booking_id || null;
        cupo.claim_key = args.p_claim_key || null;
        return { data: cupo.id, error: null };
      }
      if (name === "restore_referido_cupo_on_cancel") {
        const cupo = state.cupos.find(
          (c) =>
            c.estado === "usado" &&
            ((args.p_booking_id && c.booking_id === args.p_booking_id) ||
              (args.p_claim_key && c.claim_key === args.p_claim_key)),
        );
        if (!cupo) return { data: "not_found", error: null };
        if (new Date(cupo.caduca_at) <= new Date()) {
          cupo.estado = "caducado";
          cupo.caducado_at = new Date().toISOString();
          cupo.booking_id = null;
          cupo.usado_at = null;
          cupo.claim_key = null;
          return { data: "expired", error: null };
        }
        cupo.estado = "disponible";
        cupo.booking_id = null;
        cupo.usado_at = null;
        cupo.claim_key = null;
        return { data: "reopened", error: null };
      }
      if (name === "expire_referido_cupo") {
        const cupo = state.cupos.find((c) => c.id === args.p_cupo_id);
        if (!cupo || cupo.estado !== "disponible") {
          return { data: false, error: null };
        }
        if (new Date(cupo.caduca_at) > new Date()) {
          return { data: false, error: null };
        }
        cupo.estado = "caducado";
        cupo.caducado_at = new Date().toISOString();
        return { data: true, error: null };
      }
      if (name === "retirar_cupo_usado_en_booking") {
        const cupo = state.cupos.find(
          (c) =>
            c.booking_id === args.p_booking_id &&
            c.tipo === (args.p_tipo || TIPO_DESCUENTO_ALOJAMIENTO) &&
            c.estado === "usado",
        );
        if (!cupo) return { data: { ok: true, action: "noop" }, error: null };
        cupo.estado = "retirado";
        return {
          data: { ok: true, action: "retirado", cupo_id: cupo.id },
          error: null,
        };
      }
      return { data: null, error: { message: `unknown rpc ${name}` } };
    },
  };

  return api;
}

describe("descuento alojamiento — fetch UI (userId, no perfil.id)", () => {
  it("lanza la URL con userId aunque el perfil no traiga id", () => {
    const perfilSinId = {
      nombre: "Ana",
      credito_disponible: 0,
      // sin id a propósito (select histórico del checkout)
    };
    expect(perfilSinId.id).toBeUndefined();
    expect(
      resolveDescuentoAlojamientoApiUrl("user-abc", "alojamiento"),
    ).toBe(
      "/api/descuento-alojamiento?ensure_bienvenida=1&vertical=alojamiento",
    );
    expect(resolveDescuentoAlojamientoApiUrl("user-abc", "mascotas")).toBe(
      "/api/descuento-alojamiento",
    );
  });

  it("no fetch sin userId (aunque hubiera un perfil con id)", () => {
    expect(
      resolveDescuentoAlojamientoApiUrl(null, "alojamiento"),
    ).toBeNull();
    expect(
      resolveDescuentoAlojamientoApiUrl(undefined, "alojamiento"),
    ).toBeNull();
    expect(resolveDescuentoAlojamientoApiUrl("", "alojamiento")).toBeNull();
  });
});

describe("descuento alojamiento — importe", () => {
  it("califica solo con mínimo 60 €", () => {
    expect(qualifiesForDescuentoAlojamiento(59.99)).toBe(false);
    expect(qualifiesForDescuentoAlojamiento(60)).toBe(true);
    expect(DESCUENTO_ALOJAMIENTO_MIN_EUR).toBe(60);
    expect(DESCUENTO_ALOJAMIENTO_EUR).toBe(5);
  });

  it("no aplica sin cupo o por debajo de 60 €", () => {
    expect(
      computeDescuentoAlojamientoAplicado({
        precioTotal: 100,
        hasCupoDisponible: false,
      }),
    ).toBe(0);
    expect(
      computeDescuentoAlojamientoAplicado({
        precioTotal: 50,
        hasCupoDisponible: true,
      }),
    ).toBe(0);
  });

  it("aplica 5 € y no acumula (máx. 1)", () => {
    expect(
      computeDescuentoAlojamientoAplicado({
        precioTotal: 100,
        hasCupoDisponible: true,
      }),
    ).toBe(5);
    expect(
      tarjetaTrasDescuento({
        precioTotal: 100,
        creditoAplicado: 10,
        descuentoAplicado: 5,
      }),
    ).toBe(85);
  });

  it("no reduce por debajo de 0 tras crédito", () => {
    expect(
      computeDescuentoAlojamientoAplicado({
        precioTotal: 60,
        creditoAplicado: 58,
        hasCupoDisponible: true,
      }),
    ).toBe(2);
  });
});

describe("descuento alojamiento — premio referido tipo", () => {
  it("cliente solo alojamiento → descuento_alojamiento", async () => {
    const sb = makeDescuentoSupabase({
      bookings: [
        {
          id: "b1",
          cliente_id: "u1",
          services: { vertical: "alojamiento" },
        },
      ],
    });
    await expect(
      resolvePremioTipoParaReferidorCliente(sb, "u1"),
    ).resolves.toBe(TIPO_DESCUENTO_ALOJAMIENTO);
  });

  it("cliente con historial mascotas/niños → cliente (sin comisión)", async () => {
    const sb = makeDescuentoSupabase({
      bookings: [
        {
          id: "b1",
          cliente_id: "u1",
          services: { vertical: "mascotas" },
        },
      ],
    });
    await expect(
      resolvePremioTipoParaReferidorCliente(sb, "u1"),
    ).resolves.toBe("cliente");
  });
});

describe("descuento alojamiento — bienvenida idempotente", () => {
  it("concede una sola vez", async () => {
    const sb = makeDescuentoSupabase({
      profiles: {
        u1: {
          id: "u1",
          role: "cliente",
          descuento_alojamiento_bienvenida_at: null,
          telefono: "600111222",
        },
      },
    });
    const first = await ensureBienvenidaDescuentoAlojamiento(sb, "u1", {
      skipAntifraud: true,
    });
    expect(first.granted).toBe(true);
    expect(sb.state.cupos).toHaveLength(1);
    expect(sb.state.cupos[0].tipo).toBe(TIPO_DESCUENTO_ALOJAMIENTO);
    expect(sb.state.cupos[0].origen).toBe(ORIGEN_BIENVENIDA);

    const second = await ensureBienvenidaDescuentoAlojamiento(sb, "u1", {
      skipAntifraud: true,
    });
    expect(second.granted).toBe(false);
    expect(second.already).toBe(true);
    expect(sb.state.cupos).toHaveLength(1);
  });

  it("antifraude bloquea si misma huella ya recibió bienvenida", async () => {
    const sb = makeDescuentoSupabase({
      profiles: {
        u1: {
          id: "u1",
          role: "cliente",
          descuento_alojamiento_bienvenida_at: null,
          telefono: "600111222",
        },
        u2: {
          id: "u2",
          role: "cliente",
          descuento_alojamiento_bienvenida_at: "2026-01-01T00:00:00.000Z",
          telefono: "600999888",
        },
      },
      fingerprints: [
        { user_id: "u1", fingerprint: "fp-shared" },
        { user_id: "u2", fingerprint: "fp-shared" },
      ],
    });
    const r = await ensureBienvenidaDescuentoAlojamiento(sb, "u1");
    expect(r.granted).toBe(false);
    expect(r.reason).toBe("antifraude");
    expect(sb.state.cupos).toHaveLength(0);
  });
});

describe("descuento alojamiento — consume / cancel / caducidad", () => {
  it("consume FIFO y es idempotente por claim", async () => {
    const sb = makeDescuentoSupabase();
    const id = await grantReferidoCupo(sb, {
      referidorId: "u1",
      tipo: TIPO_DESCUENTO_ALOJAMIENTO,
      origen: ORIGEN_BIENVENIDA,
    });
    expect(id).toBeTruthy();

    const used = await consumeDescuentoAlojamientoFifo(sb, "u1", {
      bookingId: "b1",
      claimKey: "desc:grupo:g1",
    });
    expect(used).toBe(id);
    expect(sb.state.cupos[0].estado).toBe("usado");

    const again = await consumeDescuentoAlojamientoFifo(sb, "u1", {
      bookingId: "b1",
      claimKey: "desc:grupo:g1",
    });
    expect(again).toBe(id);
    expect(sb.state.cupos.filter((c) => c.estado === "usado")).toHaveLength(1);
  });

  it("no acumula: un solo cupo consumido aunque haya varios disponibles", async () => {
    const sb = makeDescuentoSupabase();
    await grantReferidoCupo(sb, {
      referidorId: "u1",
      tipo: TIPO_DESCUENTO_ALOJAMIENTO,
      origen: "referido",
    });
    await grantReferidoCupo(sb, {
      referidorId: "u1",
      tipo: TIPO_DESCUENTO_ALOJAMIENTO,
      origen: ORIGEN_BIENVENIDA,
    });
    await consumeReferidoCupoFifo(sb, "u1", TIPO_DESCUENTO_ALOJAMIENTO, {
      bookingId: "b1",
      claimKey: "one",
    });
    expect(sb.state.cupos.filter((c) => c.estado === "usado")).toHaveLength(1);
    expect(sb.state.cupos.filter((c) => c.estado === "disponible")).toHaveLength(
      1,
    );
  });

  it("cancelación reabre el cupo si no ha caducado", async () => {
    const sb = makeDescuentoSupabase();
    const id = await grantReferidoCupo(sb, {
      referidorId: "u1",
      tipo: TIPO_DESCUENTO_ALOJAMIENTO,
    });
    await consumeReferidoCupoFifo(sb, "u1", TIPO_DESCUENTO_ALOJAMIENTO, {
      bookingId: "b1",
    });
    const result = await restoreReferidoCupoOnCancel(sb, { bookingId: "b1" });
    expect(result).toBe("reopened");
    expect(sb.state.cupos.find((c) => c.id === id).estado).toBe("disponible");
  });

  it("caduca cupo disponible pasado caduca_at", async () => {
    const sb = makeDescuentoSupabase({
      cupos: [
        {
          id: "old",
          referidor_id: "u1",
          tipo: TIPO_DESCUENTO_ALOJAMIENTO,
          origen: ORIGEN_BIENVENIDA,
          concedido_at: "2025-01-01T00:00:00.000Z",
          caduca_at: "2025-07-01T00:00:00.000Z",
          estado: "disponible",
          booking_id: null,
          claim_key: null,
        },
      ],
    });
    const ok = await expireReferidoCupo(sb, "old");
    expect(ok).toBe(true);
    expect(sb.state.cupos[0].estado).toBe("caducado");
  });
});

describe("migración descuento_alojamiento", () => {
  it("incluye tipo nuevo, grant/consume/expire/retirar y origen bienvenida", () => {
    const sql = readFileSync(
      join(
        process.cwd(),
        "supabase/migrations/20261214220000_descuento_alojamiento.sql",
      ),
      "utf8",
    );
    expect(sql).toMatch(/descuento_alojamiento/);
    expect(sql).toMatch(/bienvenida/);
    expect(sql).toMatch(
      /DROP FUNCTION IF EXISTS public\.grant_referido_cupo\(uuid, text, uuid, timestamptz\);/,
    );
    expect(sql).toMatch(
      /CREATE OR REPLACE FUNCTION public\.grant_referido_cupo\(\s*p_referidor_id uuid,\s*p_tipo text,\s*p_log_id uuid DEFAULT NULL,\s*p_concedido_at timestamptz DEFAULT now\(\),\s*p_origen text DEFAULT 'referido'/s,
    );
    // Sin wrapper de 4 args (evita PGRST203 por sobrecarga ambigua)
    expect(sql).not.toMatch(
      /CREATE OR REPLACE FUNCTION public\.grant_referido_cupo\(\s*p_referidor_id uuid,\s*p_tipo text,\s*p_log_id uuid DEFAULT NULL,\s*p_concedido_at timestamptz DEFAULT now\(\)\s*\)/s,
    );
    expect(sql).toMatch(/consume_referido_cupo_fifo/);
    expect(sql).toMatch(/expire_referido_cupo/);
    expect(sql).toMatch(/retirar_premio_referido/);
    expect(sql).toMatch(/retirar_cupo_usado_en_booking/);
    expect(sql).toMatch(/descuento_alojamiento_bienvenida_at/);
    expect(sql).toMatch(/descuento_alojamiento_aplicado/);
  });

  it("delete_account_anonymize ya borra referido_cupos (cubre el tipo nuevo)", () => {
    const sql = readFileSync(
      join(
        process.cwd(),
        "supabase/migrations/20261214180000_archivo_fiscal_anonimizacion.sql",
      ),
      "utf8",
    );
    expect(sql).toMatch(
      /DELETE FROM public\.referido_cupos WHERE referidor_id = p_user_id/,
    );
  });
});
