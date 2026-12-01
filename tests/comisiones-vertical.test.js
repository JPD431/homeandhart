import { describe, expect, it } from "vitest";
import {
  applyClientPriceForVertical,
  getClientCommissionRate,
  getProviderCommissionRate,
  orderWouldChargeClientCommission,
  orderWouldChargeProviderCommission,
  ratesForNewBooking,
  resolveStoredClientCommissionRate,
  resolveStoredProviderCommissionRate,
} from "@/app/lib/comisiones-vertical";
import { applyClientPrice } from "@/app/lib/pricing-reserva";
import {
  getIngresoProveedorFromBooking,
  roundMoney,
} from "@/app/lib/ingresos-proveedor";
import { calcularBoteRepartoIncidencia } from "@/app/lib/incidencia-reparto-bote";

describe("tasas por vertical", () => {
  it("alojamiento: cliente 0 %, proveedor 11 %", () => {
    expect(getClientCommissionRate("alojamiento")).toBe(0);
    expect(getProviderCommissionRate("alojamiento")).toBe(0.11);
    expect(applyClientPrice(100, "alojamiento")).toBe(100);
  });

  it("mascotas: cliente 10 %, proveedor 5 %", () => {
    expect(getClientCommissionRate("mascotas")).toBe(0.1);
    expect(getProviderCommissionRate("mascotas")).toBe(0.05);
    expect(applyClientPriceForVertical(100, "mascotas")).toBe(110);
  });

  it("ninos: cliente 11 %, proveedor 0 %", () => {
    expect(getClientCommissionRate("ninos")).toBe(0.11);
    expect(getProviderCommissionRate("ninos")).toBe(0);
    expect(applyClientPrice(100, "ninos")).toBe(111);
  });
});

describe("ratesForNewBooking", () => {
  it("persiste tasas de vertical", () => {
    expect(ratesForNewBooking({ vertical: "alojamiento" })).toEqual({
      tasa_comision_cliente: 0,
      tasa_comision_proveedor: 0.11,
    });
    expect(ratesForNewBooking({ vertical: "ninos" })).toEqual({
      tasa_comision_cliente: 0.11,
      tasa_comision_proveedor: 0,
    });
  });

  it("reserva gratis cliente → tasa cliente 0", () => {
    expect(
      ratesForNewBooking({ vertical: "ninos", clienteSinComision: true }),
    ).toEqual({
      tasa_comision_cliente: 0,
      tasa_comision_proveedor: 0,
    });
  });
});

describe("bundle mixto", () => {
  it("suma comisión servicio a servicio", () => {
    const lines = [
      { base: 100, vertical: "alojamiento" },
      { base: 100, vertical: "mascotas" },
      { base: 100, vertical: "ninos" },
    ];
    const commission = roundMoney(
      lines.reduce(
        (sum, l) => sum + (applyClientPrice(l.base, l.vertical) - l.base),
        0,
      ),
    );
    expect(commission).toBe(21);
  });

  it("orderWouldChargeClientCommission / Provider", () => {
    expect(orderWouldChargeClientCommission(["alojamiento"])).toBe(false);
    expect(orderWouldChargeClientCommission(["alojamiento", "ninos"])).toBe(
      true,
    );
    expect(orderWouldChargeProviderCommission(["ninos"])).toBe(false);
    expect(orderWouldChargeProviderCommission(["ninos", "alojamiento"])).toBe(
      true,
    );
  });
});

describe("tasas almacenadas en reserva", () => {
  it("reserva antigua con 0.14 / 0.04", () => {
    const booking = {
      precio_base: 100,
      precio_total: 114,
      tasa_comision_cliente: 0.14,
      tasa_comision_proveedor: 0.04,
    };
    expect(resolveStoredClientCommissionRate(booking)).toBe(0.14);
    expect(resolveStoredProviderCommissionRate(booking)).toBe(0.04);
    expect(getIngresoProveedorFromBooking(booking)).toBe(96);
    expect(calcularBoteRepartoIncidencia(booking)).toMatchObject({
      comision_cliente: 14,
      comision_proveedor: 4,
      bote: 96,
    });
  });

  it("alojamiento nuevo 0 % / 11 %", () => {
    const booking = {
      precio_base: 100,
      precio_total: 100,
      tasa_comision_cliente: 0,
      tasa_comision_proveedor: 0.11,
    };
    expect(resolveStoredClientCommissionRate(booking)).toBe(0);
    expect(resolveStoredProviderCommissionRate(booking)).toBe(0.11);
    expect(getIngresoProveedorFromBooking(booking)).toBe(89);
    expect(calcularBoteRepartoIncidencia(booking)).toMatchObject({
      comision_cliente: 0,
      comision_proveedor: 11,
      bote: 89,
    });
  });

  it("null → fallback legacy 0.14 / 0.04", () => {
    expect(
      resolveStoredClientCommissionRate({
        precio_base: 100,
        precio_total: 114,
      }),
    ).toBe(0.14);
    expect(
      resolveStoredProviderCommissionRate({
        precio_base: 100,
        precio_total: 114,
      }),
    ).toBe(0.04);
  });

  it("proveedor_sin_comision fuerza tasa efectiva 0", () => {
    expect(
      resolveStoredProviderCommissionRate({
        tasa_comision_proveedor: 0.11,
        proveedor_sin_comision: true,
      }),
    ).toBe(0);
  });
});
