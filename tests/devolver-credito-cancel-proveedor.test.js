import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { devolverCreditoCliente } = vi.hoisted(() => ({
  devolverCreditoCliente: vi.fn(),
}));

vi.mock("@/app/lib/stripe-reembolso", () => ({
  roundMoney: (n) => Math.round(Number(n) * 100) / 100,
  devolverCreditoCliente: (...args) => devolverCreditoCliente(...args),
  calcularReembolsoTotal: (booking) => {
    const precioTotal = Number(booking.precio_total) || 0;
    const creditoAplicado = Number(booking.credito_aplicado) || 0;
    const bruto = Math.round(precioTotal * 100) / 100;
    const credito = Math.round(creditoAplicado * 100) / 100;
    const tarjeta = Math.round((bruto - credito) * 100) / 100;
    return { pct: 100, bruto, credito, tarjeta };
  },
}));

import {
  creditRestoreKeyCancelProveedor,
  restaurarCreditoAplicadoCancelProveedor,
} from "@/app/lib/devolver-credito-cancel-proveedor";
import { calcularReembolsoTotal } from "@/app/lib/stripe-reembolso";

function makeSupabase({ updateError = null } = {}) {
  const update = vi.fn(() => ({
    eq: vi.fn(() => ({
      is: vi.fn(async () => ({ error: updateError })),
    })),
  }));
  return {
    from: vi.fn(() => ({ update })),
    _update: update,
  };
}

describe("calcularReembolsoTotal · modos de pago", () => {
  it("solo tarjeta", () => {
    expect(
      calcularReembolsoTotal({ precio_total: 114, credito_aplicado: 0 }),
    ).toEqual({ pct: 100, bruto: 114, credito: 0, tarjeta: 114 });
  });

  it("parcialmente con crédito", () => {
    expect(
      calcularReembolsoTotal({ precio_total: 114, credito_aplicado: 40 }),
    ).toEqual({ pct: 100, bruto: 114, credito: 40, tarjeta: 74 });
  });

  it("totalmente con crédito (sin cargo Stripe)", () => {
    expect(
      calcularReembolsoTotal({ precio_total: 90, credito_aplicado: 90 }),
    ).toEqual({ pct: 100, bruto: 90, credito: 90, tarjeta: 0 });
  });
});

describe("restaurarCreditoAplicadoCancelProveedor", () => {
  beforeEach(() => {
    devolverCreditoCliente.mockReset();
  });

  it("solo tarjeta: no restaura crédito", async () => {
    const supabase = makeSupabase();
    const booking = {
      id: "b-card",
      cliente_id: "c1",
      precio_total: 111,
      credito_aplicado: 0,
      payment_intent_id: "pi_1",
    };

    const result = await restaurarCreditoAplicadoCancelProveedor(
      supabase,
      booking,
    );

    expect(result.skipped).toBe(true);
    expect(result.credito_devuelto).toBe(0);
    expect(result.reembolso).toEqual({
      pct: 100,
      bruto: 111,
      credito: 0,
      tarjeta: 111,
    });
    expect(devolverCreditoCliente).not.toHaveBeenCalled();
  });

  it("parcialmente con crédito: restaura solo credito_aplicado", async () => {
    devolverCreditoCliente.mockResolvedValue(30);
    const supabase = makeSupabase();
    const booking = {
      id: "b-mix",
      cliente_id: "c1",
      precio_total: 111,
      credito_aplicado: 30,
      payment_intent_id: "pi_1",
    };

    const result = await restaurarCreditoAplicadoCancelProveedor(
      supabase,
      booking,
      "[test]",
    );

    expect(result.skipped).toBe(false);
    expect(result.credito_devuelto).toBe(30);
    expect(result.reembolso.tarjeta).toBe(81);
    expect(result.reembolso.credito).toBe(30);
    expect(devolverCreditoCliente).toHaveBeenCalledWith(
      supabase,
      "c1",
      30,
      "[test]",
      { idempotencyKey: "credit-restore:cancel-proveedor:b-mix" },
    );
    expect(creditRestoreKeyCancelProveedor("b-mix")).toBe(
      "credit-restore:cancel-proveedor:b-mix",
    );
  });

  it("totalmente con crédito: sin cargo Stripe, restaura todo el crédito", async () => {
    devolverCreditoCliente.mockResolvedValue(100);
    const supabase = makeSupabase();
    const booking = {
      id: "b-credit",
      cliente_id: "c1",
      precio_total: 100,
      credito_aplicado: 100,
      payment_intent_id: null,
    };

    const result = await restaurarCreditoAplicadoCancelProveedor(
      supabase,
      booking,
      "[test]",
    );

    expect(result.reembolso).toEqual({
      pct: 100,
      bruto: 100,
      credito: 100,
      tarjeta: 0,
    });
    expect(result.credito_devuelto).toBe(100);
    expect(devolverCreditoCliente).toHaveBeenCalledTimes(1);
    expect(devolverCreditoCliente.mock.calls[0][4].idempotencyKey).toBe(
      "credit-restore:cancel-proveedor:b-credit",
    );
  });

  it("segunda llamada reutiliza la misma key (no doble abono)", async () => {
    devolverCreditoCliente
      .mockResolvedValueOnce(25)
      .mockResolvedValueOnce(25);
    const supabase = makeSupabase();
    const booking = {
      id: "b-retry",
      cliente_id: "c1",
      precio_total: 80,
      credito_aplicado: 25,
    };

    await restaurarCreditoAplicadoCancelProveedor(supabase, booking, "[test]");
    await restaurarCreditoAplicadoCancelProveedor(supabase, booking, "[test]");

    expect(devolverCreditoCliente).toHaveBeenCalledTimes(2);
    expect(devolverCreditoCliente.mock.calls[0][4]).toEqual(
      devolverCreditoCliente.mock.calls[1][4],
    );
    expect(devolverCreditoCliente.mock.calls[0][4].idempotencyKey).toBe(
      "credit-restore:cancel-proveedor:b-retry",
    );
  });
});
