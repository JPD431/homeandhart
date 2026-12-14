import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("server-only", () => ({}));

vi.mock("@/app/lib/send-platform-email", () => ({
  sendPlatformEmail: vi.fn(async () => ({ ok: true, status: 200 })),
}));

import { sendPlatformEmail } from "@/app/lib/send-platform-email";
import {
  RETIRO_MOTIVO_CANCELACION,
  retirarPremioReferido,
  shouldRetirarPremioPorReembolsoParcial,
} from "@/app/lib/referidos-retiro";

const MIGRATION = readFileSync(
  join(
    process.cwd(),
    "supabase/migrations/20261214200000_referidos_retiro_premio.sql",
  ),
  "utf8",
);

const ANONIMIZE = readFileSync(
  join(
    process.cwd(),
    "supabase/migrations/20261214180000_archivo_fiscal_anonimizacion.sql",
  ),
  "utf8",
);

describe("shouldRetirarPremioPorReembolsoParcial", () => {
  it("solo si cliente > 50% del total", () => {
    expect(
      shouldRetirarPremioPorReembolsoParcial({
        importeCliente: 60,
        precioTotal: 100,
      }),
    ).toBe(true);
    expect(
      shouldRetirarPremioPorReembolsoParcial({
        importeCliente: 50,
        precioTotal: 100,
      }),
    ).toBe(false);
    expect(
      shouldRetirarPremioPorReembolsoParcial({
        importeCliente: 40,
        precioTotal: 100,
      }),
    ).toBe(false);
    expect(
      shouldRetirarPremioPorReembolsoParcial({
        importeCliente: 10,
        precioTotal: 0,
      }),
    ).toBe(false);
  });
});

describe("migración retirar_premio_referido", () => {
  it("amplía estados y define función idempotente", () => {
    expect(MIGRATION).toMatch(/retirado/);
    expect(MIGRATION).toMatch(/revision/);
    expect(MIGRATION).toMatch(/CREATE OR REPLACE FUNCTION public\.retirar_premio_referido/);
    expect(MIGRATION).toMatch(/GREATEST\(COALESCE\(%I, 0\) - 1, 0\)/);
    expect(MIGRATION).toMatch(/ON CONFLICT|already|resultado IN \('retirado', 'revision'\)/);
    expect(MIGRATION).toMatch(/GRANT EXECUTE ON FUNCTION public\.retirar_premio_referido/);
    expect(MIGRATION).toMatch(/service_role/);
    expect(MIGRATION).toMatch(/resuelto_motivo/);
  });

  it("booking_id de origen ya está en referidos_premios_log (no hace falta en cupos)", () => {
    expect(MIGRATION).toMatch(/booking_id = p_booking_id/);
    expect(MIGRATION).toMatch(/WHERE log_id = v_log\.id/);
  });

  it("delete_account_anonymize vigente sigue borrando referido_cupos (incluye retirado)", () => {
    expect(ANONIMIZE).toMatch(/DELETE FROM public\.referido_cupos WHERE referidor_id/);
    // Nuevo estado no rompe el DELETE (no filtra por estado)
    expect(ANONIMIZE).not.toMatch(
      /DELETE FROM public\.referido_cupos WHERE.*estado/,
    );
  });
});

describe("retirarPremioReferido (RPC wrapper)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sendPlatformEmail.mockResolvedValue({ ok: true, status: 200 });
  });

  function adminWithRpc(payload) {
    return {
      rpc: vi.fn(async () => ({ data: payload, error: null })),
    };
  }

  it("cupo disponible → retira y envía email", async () => {
    const admin = adminWithRpc({
      ok: true,
      action: "retirado",
      notify: true,
      referidor_id: "ref-1",
      log_id: "log-1",
    });
    const r = await retirarPremioReferido(
      admin,
      "bk-1",
      RETIRO_MOTIVO_CANCELACION,
    );
    expect(admin.rpc).toHaveBeenCalledWith("retirar_premio_referido", {
      p_booking_id: "bk-1",
      p_motivo: RETIRO_MOTIVO_CANCELACION,
    });
    expect(r.action).toBe("retirado");
    expect(sendPlatformEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        tipo: "referido_premio_retirado",
        referidor_id: "ref-1",
      }),
    );
  });

  it("cupo usado → revision sin email", async () => {
    const admin = adminWithRpc({
      ok: true,
      action: "revision",
      notify: false,
      referidor_id: "ref-1",
      log_id: "log-1",
    });
    const r = await retirarPremioReferido(admin, "bk-1", "cancelacion");
    expect(r.action).toBe("revision");
    expect(sendPlatformEmail).not.toHaveBeenCalled();
  });

  it("retenido → denegado sin email", async () => {
    const admin = adminWithRpc({
      ok: true,
      action: "denegado",
      notify: false,
      log_id: "log-ret",
    });
    const r = await retirarPremioReferido(admin, "bk-1", "cancelacion");
    expect(r.action).toBe("denegado");
    expect(sendPlatformEmail).not.toHaveBeenCalled();
  });

  it("sin premio → noop", async () => {
    const admin = adminWithRpc({ ok: true, action: "noop", notify: false });
    const r = await retirarPremioReferido(admin, "bk-none", "cancelacion");
    expect(r.action).toBe("noop");
    expect(sendPlatformEmail).not.toHaveBeenCalled();
  });

  it("doble llamada idempotente (already)", async () => {
    const admin = adminWithRpc({
      ok: true,
      action: "already",
      resultado: "retirado",
      notify: false,
      log_id: "log-1",
    });
    const r1 = await retirarPremioReferido(admin, "bk-1", "cancelacion");
    const r2 = await retirarPremioReferido(admin, "bk-1", "cancelacion");
    expect(r1.action).toBe("already");
    expect(r2.action).toBe("already");
    expect(sendPlatformEmail).not.toHaveBeenCalled();
    expect(admin.rpc).toHaveBeenCalledTimes(2);
  });

  it("SQL descuenta con GREATEST(..., 0) — contador nunca negativo", () => {
    expect(MIGRATION).toMatch(
      /GREATEST\(COALESCE\(%I, 0\) - 1, 0\)/,
    );
  });
});

describe("cableado cancelación / reembolso", () => {
  it("cancelar-cliente y cancel-proveedor llaman retirarPremioTrasCancelacion", () => {
    const cancelCliente = readFileSync(
      join(process.cwd(), "app/api/bookings/cancelar-cliente/route.js"),
      "utf8",
    );
    const cancelProv = readFileSync(
      join(process.cwd(), "app/api/bookings/cancel-proveedor/route.js"),
      "utf8",
    );
    expect(cancelCliente).toMatch(/retirarPremioTrasCancelacion/);
    expect(cancelProv).toMatch(/retirarPremioTrasCancelacion/);
  });

  it("incidencia reembolso total y reparto >50% cableados", () => {
    const reemb = readFileSync(
      join(process.cwd(), "app/lib/incidencia-reembolso-total.js"),
      "utf8",
    );
    const reparto = readFileSync(
      join(process.cwd(), "app/lib/incidencia-reparto.js"),
      "utf8",
    );
    expect(reemb).toMatch(/retirarPremioTrasReembolsoTotal/);
    expect(reparto).toMatch(/retirarPremioTrasReembolsoParcialSiAplica/);
  });
});
