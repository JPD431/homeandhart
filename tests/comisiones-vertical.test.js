import { describe, expect, it } from "vitest";
import {
  applyClientPriceForVertical,
  getClientCommissionRate,
  getProviderCommissionRate,
  orderWouldChargeClientCommission,
  orderWouldChargeProviderCommission,
  resolveProviderCommissionRateForBooking,
} from "@/app/lib/comisiones-vertical";
import { applyClientPrice } from "@/app/lib/pricing-reserva";
import {
  getIngresoProveedorFromBooking,
  roundMoney,
} from "@/app/lib/ingresos-proveedor";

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

describe("bundle mixto", () => {
  it("suma comisión servicio a servicio", () => {
    const lines = [
      { base: 100, vertical: "alojamiento" }, // +0
      { base: 100, vertical: "mascotas" }, // +10
      { base: 100, vertical: "ninos" }, // +11
    ];
    const commission = roundMoney(
      lines.reduce(
        (sum, l) =>
          sum + (applyClientPrice(l.base, l.vertical) - l.base),
        0,
      ),
    );
    expect(commission).toBe(21);
  });

  it("orderWouldChargeClientCommission: solo alojamiento → false", () => {
    expect(orderWouldChargeClientCommission(["alojamiento"])).toBe(false);
    expect(
      orderWouldChargeClientCommission(["alojamiento", "ninos"]),
    ).toBe(true);
  });

  it("orderWouldChargeProviderCommission: solo ninos → false", () => {
    expect(orderWouldChargeProviderCommission(["ninos"])).toBe(false);
    expect(
      orderWouldChargeProviderCommission(["ninos", "alojamiento"]),
    ).toBe(true);
  });
});

describe("reserva gratis no se gasta si comisión ya es 0 %", () => {
  it("cliente: pedido solo alojamiento no debería reclamar cupo", () => {
    expect(orderWouldChargeClientCommission(["alojamiento", "alojamiento"])).toBe(
      false,
    );
  });

  it("proveedor: solo niñeras no debería reclamar cupo", () => {
    expect(orderWouldChargeProviderCommission(["ninos"])).toBe(false);
  });
});

describe("histórico proveedor", () => {
  it("ratio ~1.14 → tasa legacy 4 %", () => {
    expect(
      resolveProviderCommissionRateForBooking({
        precio_base: 100,
        precio_total: 114,
        vertical: "alojamiento",
      }),
    ).toBe(0.04);
    expect(
      getIngresoProveedorFromBooking({
        precio_base: 100,
        precio_total: 114,
        vertical: "alojamiento",
      }),
    ).toBe(96);
  });

  it("nueva reserva alojamiento (0 % cliente) → 11 % proveedor", () => {
    expect(
      resolveProviderCommissionRateForBooking({
        precio_base: 100,
        precio_total: 100,
        vertical: "alojamiento",
      }),
    ).toBe(0.11);
    expect(
      getIngresoProveedorFromBooking({
        precio_base: 100,
        precio_total: 100,
        vertical: "alojamiento",
      }),
    ).toBe(89);
  });

  it("niñeras nuevas: proveedor 0 %", () => {
    expect(
      getIngresoProveedorFromBooking({
        precio_base: 100,
        precio_total: 111,
        vertical: "ninos",
      }),
    ).toBe(100);
  });
});
