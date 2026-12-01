import { describe, expect, it } from "vitest";
import {
  getBookingPrecioBase,
  getIngresoProveedor,
  getIngresoProveedorFromBooking,
  getPrecioBaseProveedor,
  roundMoney,
} from "@/app/lib/ingresos-proveedor";

describe("roundMoney", () => {
  it("redondea a 2 decimales", () => {
    expect(roundMoney(1.234)).toBe(1.23);
    expect(roundMoney(1.236)).toBe(1.24);
    expect(roundMoney("2.5")).toBe(2.5);
  });
});

describe("importes del proveedor", () => {
  it("sin vertical asume legacy 14 % de cliente al inferir base", () => {
    expect(roundMoney(getPrecioBaseProveedor(114))).toBe(100);
    expect(getPrecioBaseProveedor(null)).toBe(0);
  });

  it("con vertical ninos: total 111 → base 100; ingreso 100 % (0 % proveedor)", () => {
    expect(roundMoney(getPrecioBaseProveedor(111, "ninos"))).toBe(100);
    expect(getIngresoProveedor(111, { vertical: "ninos" })).toBe(100);
  });

  it("sin comisión cobra el 100 % de la base", () => {
    expect(getIngresoProveedor(114, { sinComision: true })).toBe(100);
  });
});

describe("getBookingPrecioBase", () => {
  it("usa precio_base cuando existe", () => {
    expect(getBookingPrecioBase({ precio_base: 100, precio_total: 999 })).toBe(100);
  });

  it("infiere la base en reservas antiguas", () => {
    expect(getBookingPrecioBase({ precio_total: 114 })).toBe(100);
  });

  it("cliente sin comisión: el total ya es la base", () => {
    expect(
      getBookingPrecioBase({ precio_total: 100, cliente_sin_comision: true }),
    ).toBe(100);
  });
});

describe("getIngresoProveedorFromBooking", () => {
  it("usa tasa_comision_proveedor almacenada (legacy 0.04)", () => {
    expect(
      getIngresoProveedorFromBooking({
        precio_total: 114,
        precio_base: 100,
        tasa_comision_proveedor: 0.04,
      }),
    ).toBe(96);
  });

  it("alojamiento nuevo 0.11", () => {
    expect(
      getIngresoProveedorFromBooking({
        precio_total: 100,
        precio_base: 100,
        tasa_comision_proveedor: 0.11,
      }),
    ).toBe(89);
  });

  it("proveedor_sin_comision en la reserva", () => {
    expect(
      getIngresoProveedorFromBooking({
        precio_total: 114,
        precio_base: 100,
        tasa_comision_proveedor: 0.04,
        proveedor_sin_comision: true,
      }),
    ).toBe(100);
  });

  it("la opción explícita manda sobre la reserva", () => {
    expect(
      getIngresoProveedorFromBooking(
        {
          precio_total: 114,
          precio_base: 100,
          tasa_comision_proveedor: 0.04,
          proveedor_sin_comision: true,
        },
        { sinComisionProveedor: false },
      ),
    ).toBe(96);
  });
});
