import { describe, expect, it } from "vitest";
import {
  formatClientGestionFootnote,
  getClientGestionAmount,
  getClientPriceFootnote,
} from "@/app/lib/booking-display";
import { translations } from "@/app/lib/i18n";

describe("formatClientGestionFootnote", () => {
  it("comisión 0 → Sin gastos de gestión", () => {
    expect(formatClientGestionFootnote(0, "es")).toEqual({
      kind: "sin_gestion",
      amount: 0,
      text: "Sin gastos de gestión",
    });
    expect(formatClientGestionFootnote(0, "en").text).toBe("No management fees");
  });

  it("comisión > 0 → importe con formato local", () => {
    expect(formatClientGestionFootnote(1.26, "es")).toEqual({
      kind: "incluidos",
      amount: 1.26,
      text: "Gastos de gestión incluidos: 1,26 €",
    });
    expect(formatClientGestionFootnote(1.26, "en").text).toBe(
      "Management fees included: 1.26 €",
    );
  });
});

describe("getClientPriceFootnote desde reserva", () => {
  it("reserva antigua 0.14 muestra importe", () => {
    const footnote = getClientPriceFootnote({
      precio_base: 100,
      precio_total: 114,
      tasa_comision_cliente: 0.14,
    });
    expect(footnote).toMatchObject({
      kind: "incluidos",
      amount: 14,
      text: "Gastos de gestión incluidos: 14,00 €",
    });
  });

  it("alojamiento 0 % / 11 % → sin gastos cliente", () => {
    expect(
      getClientGestionAmount({
        precio_base: 100,
        precio_total: 100,
        tasa_comision_cliente: 0,
        tasa_comision_proveedor: 0.11,
      }),
    ).toBe(0);
    expect(
      getClientPriceFootnote({
        precio_base: 100,
        precio_total: 100,
        tasa_comision_cliente: 0,
      }).kind,
    ).toBe("sin_gestion");
  });

  it("reserva gratis → sin gastos", () => {
    expect(
      getClientPriceFootnote({
        precio_base: 100,
        precio_total: 100,
        cliente_sin_comision: true,
        tasa_comision_cliente: 0,
      }).text,
    ).toBe("Sin gastos de gestión");
  });
});

describe("i18n reservar / reserva", () => {
  it("es y en exponen leyendas con importe", () => {
    expect(translations.es.reservar.sinGastosGestionLabel).toBe(
      "Sin gastos de gestión",
    );
    expect(translations.es.reservar.gastosGestionIncluidos(1.26)).toBe(
      "Gastos de gestión incluidos: 1,26 €",
    );
    expect(translations.en.reservar.sinGastosGestionLabel).toBe(
      "No management fees",
    );
    expect(translations.en.reservar.gastosGestionIncluidos(1.26)).toBe(
      "Management fees included: 1.26 €",
    );
    expect(translations.es.reserva.gastosGestionIncluidos(2)).toBe(
      "Gastos de gestión incluidos: 2,00 €",
    );
    expect(translations.en.reserva.gastosGestionIncluidos(2)).toBe(
      "Management fees included: 2.00 €",
    );
  });
});
