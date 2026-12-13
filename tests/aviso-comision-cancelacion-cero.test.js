import { describe, expect, it } from "vitest";
import {
  cancelPolicyDescriptionForCheckout,
  shouldShowComisionGestionNoDevueltaAviso,
  getClientCommissionForCancelAviso,
} from "@/app/lib/cancelacion-cliente-reparto";
import { wasClientCommissionRetainedOnCancel } from "@/app/lib/booking-display";
import { translations } from "@/app/lib/i18n";

describe("shouldShowComisionGestionNoDevueltaAviso", () => {
  it("comisión > 0 y ≤7 días: muestra la frase", () => {
    expect(
      shouldShowComisionGestionNoDevueltaAviso({
        comision_cliente: 10,
        hoursUntilStart: 5 * 24,
      }),
    ).toBe(true);

    expect(
      shouldShowComisionGestionNoDevueltaAviso({
        booking: {
          precio_base: 100,
          precio_total: 110,
          tasa_comision_cliente: 0.1,
        },
        hoursUntilStart: 48,
      }),
    ).toBe(true);
  });

  it("comisión = 0: no muestra la frase (alojamiento / sin comisión)", () => {
    expect(
      shouldShowComisionGestionNoDevueltaAviso({
        comision_cliente: 0,
        hoursUntilStart: 24,
      }),
    ).toBe(false);

    // Alojamiento con tasa 0 y ≤7 días
    expect(
      shouldShowComisionGestionNoDevueltaAviso({
        booking: {
          precio_base: 100,
          precio_total: 100,
          tasa_comision_cliente: 0,
          services: { vertical: "alojamiento" },
        },
        vertical: "alojamiento",
        hoursUntilStart: 24,
      }),
    ).toBe(false);

    // Sin tasa almacenada + vertical alojamiento (no inventar legacy 14 %)
    expect(
      getClientCommissionForCancelAviso(
        { precio_total: 100, services: { vertical: "alojamiento" } },
        "alojamiento",
      ),
    ).toBe(0);
    expect(
      shouldShowComisionGestionNoDevueltaAviso({
        booking: { precio_total: 100, services: { vertical: "alojamiento" } },
        vertical: "alojamiento",
        hoursUntilStart: 12,
      }),
    ).toBe(false);
  });

  it("más de 7 días: no muestra la frase aunque haya comisión", () => {
    expect(
      shouldShowComisionGestionNoDevueltaAviso({
        comision_cliente: 10,
        hoursUntilStart: 169,
      }),
    ).toBe(false);

    expect(
      shouldShowComisionGestionNoDevueltaAviso({
        booking: {
          precio_base: 100,
          precio_total: 110,
          tasa_comision_cliente: 0.1,
        },
        hoursUntilStart: 8 * 24,
      }),
    ).toBe(false);
  });
});

describe("wasClientCommissionRetainedOnCancel", () => {
  it("no marca retención si la comisión cliente es 0", () => {
    expect(
      wasClientCommissionRetainedOnCancel({
        estado: "cancelada",
        precio_base: 100,
        precio_total: 100,
        tasa_comision_cliente: 0,
        reembolso_cliente_pct: 100,
        reembolso_cliente_total: 100,
      }),
    ).toBe(false);
  });
});

describe("cancelPolicyDescriptionForCheckout", () => {
  const esConFrase =
    "Cancelación gratuita hasta 24h antes · 50% de reembolso dentro de las 24h previas · la comisión de gestión no se devuelve con ≤7 días";
  const esSinFrase =
    "Cancelación gratuita hasta 24h antes · 50% de reembolso dentro de las 24h previas";
  const enConFrase =
    "Free cancellation up to 24h before · 50% refund within the 24h prior · management fee not refunded within ≤7 days";

  it("quita la frase si comisión cliente es 0 (alojamiento / sin comisión)", () => {
    expect(
      cancelPolicyDescriptionForCheckout(esConFrase, { comision_cliente: 0 }),
    ).toBe(esSinFrase);
    expect(
      cancelPolicyDescriptionForCheckout(esConFrase, {
        vertical: "alojamiento",
      }),
    ).toBe(esSinFrase);
    expect(
      cancelPolicyDescriptionForCheckout(esConFrase, {
        vertical: "ninos",
        clienteSinComision: true,
      }),
    ).toBe(esSinFrase);
    expect(
      cancelPolicyDescriptionForCheckout(enConFrase, { comision_cliente: 0 }),
    ).not.toMatch(/management fee/i);
  });

  it("mantiene la frase si hay comisión cliente > 0", () => {
    expect(
      cancelPolicyDescriptionForCheckout(esConFrase, { comision_cliente: 12 }),
    ).toBe(esConFrase);
    expect(
      cancelPolicyDescriptionForCheckout(esConFrase, { vertical: "ninos" }),
    ).toBe(esConFrase);
  });
});

describe("i18n: frase de comisión solo con flag", () => {
  it("ES/EN incluyen la frase solo si comisionNoDevuelta", () => {
    for (const lang of ["es", "en"]) {
      const withFlag = translations[lang].reserva.confirmarCancelarCliente(
        "10,00 €",
        { comisionNoDevuelta: true },
      );
      const withoutFlag = translations[lang].reserva.confirmarCancelarCliente(
        "10,00 €",
        { comisionNoDevuelta: false },
      );
      expect(withFlag.toLowerCase()).toMatch(/gestión|management fee/);
      expect(withoutFlag.toLowerCase()).not.toMatch(/gestión|management fee/);
    }
  });
});
