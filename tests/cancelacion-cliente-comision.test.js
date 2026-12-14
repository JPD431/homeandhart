import { describe, expect, it } from "vitest";
import {
  calcularCancelacionCliente,
  calcularRepartoCancelacionCliente,
  previewCancelacionClienteDesdeBooking,
} from "@/app/lib/cancelacion-cliente-reparto";
import { translations } from "@/app/lib/i18n";

const BASE = 100;
const COMISION = 10;
const TOTAL = 110;

describe("calcularCancelacionCliente — casos moderada (base 100, comisión 10)", () => {
  it("> 7 días (pct 100): reembolso 110, proveedor 0, plataforma 0", () => {
    const r = calcularCancelacionCliente({
      precio_base: BASE,
      precio_total: TOTAL,
      pct: 100,
      hoursUntilStart: 169,
    });
    expect(r.reembolso_bruto).toBe(110);
    expect(r.parte_proveedor).toBe(0);
    expect(r.comision_plataforma).toBe(0);
    expect(r.retain_full_commission).toBe(false);
    expect(r.comision_no_devuelta).toBe(0);
  });

  it("5 días (pct 100): reembolso 100, plataforma 10, proveedor 0", () => {
    const r = calcularCancelacionCliente({
      precio_base: BASE,
      precio_total: TOTAL,
      pct: 100,
      hoursUntilStart: 5 * 24,
    });
    expect(r.reembolso_bruto).toBe(100);
    expect(r.comision_plataforma).toBe(10);
    expect(r.parte_proveedor).toBe(0);
    expect(r.retain_full_commission).toBe(true);
    expect(r.comision_no_devuelta).toBe(10);
  });

  it("2 días (pct 50): reembolso 50, plataforma 14.50, proveedor 45.50", () => {
    const r = calcularCancelacionCliente({
      precio_base: BASE,
      precio_total: TOTAL,
      pct: 50,
      hoursUntilStart: 2 * 24,
    });
    expect(r.reembolso_bruto).toBe(50);
    expect(r.comision_plataforma).toBe(14.5);
    expect(r.parte_proveedor).toBe(45.5);
    expect(r.retain_full_commission).toBe(true);
    // Sobre base no reembolsada: 4.50 plataforma + 45.50 proveedor
    const sobreBase = calcularRepartoCancelacionCliente(BASE, 50);
    expect(sobreBase.comision_plataforma).toBe(4.5);
    expect(sobreBase.parte_proveedor).toBe(45.5);
  });

  it("< 24 h (pct 0): reembolso 0, plataforma 28, proveedor 82", () => {
    const r = calcularCancelacionCliente({
      precio_base: BASE,
      precio_total: TOTAL,
      pct: 0,
      hoursUntilStart: 12,
    });
    expect(r.reembolso_bruto).toBe(0);
    expect(r.comision_plataforma).toBe(28);
    expect(r.parte_proveedor).toBe(82);
    expect(r.retain_full_commission).toBe(true);
  });

  it("comisión 0 (alojamiento): pct 100 ≤7d no cambia nada", () => {
    const r = calcularCancelacionCliente({
      precio_base: 100,
      precio_total: 100,
      pct: 100,
      hoursUntilStart: 5 * 24,
    });
    expect(r.comision_cliente).toBe(0);
    expect(r.retain_full_commission).toBe(false);
    expect(r.reembolso_bruto).toBe(100);
    expect(r.comision_plataforma).toBe(0);
    expect(r.parte_proveedor).toBe(0);
  });

  it("crédito aplicado: reparto tarjeta/crédito proporcional y ≤ pagado", () => {
    const r = calcularCancelacionCliente({
      precio_base: BASE,
      precio_total: TOTAL,
      pct: 50,
      hoursUntilStart: 2 * 24,
      credito_aplicado: 22,
    });
    // reembolso 50; crédito 22/110 del bruto
    expect(r.reembolso_bruto).toBe(50);
    expect(r.reembolso_credito).toBe(10);
    expect(r.reembolso_tarjeta).toBe(40);
    expect(r.reembolso_credito + r.reembolso_tarjeta).toBe(r.reembolso_bruto);
    expect(r.reembolso_credito).toBeLessThanOrEqual(22);
  });
});

describe("calcularCancelacionCliente — descuento alojamiento 5 €", () => {
  it("100 %: reembolso = pagado (total − 5), no el listado", () => {
    const r = calcularCancelacionCliente({
      precio_base: 70.2,
      precio_total: 70.2,
      pct: 100,
      hoursUntilStart: 200,
      descuento_alojamiento_aplicado: 5,
    });
    expect(r.pagado_cliente).toBe(65.2);
    expect(r.importe_tarjeta).toBe(65.2);
    expect(r.reembolso_bruto).toBe(65.2);
    expect(r.reembolso_tarjeta).toBe(65.2);
    expect(r.reembolso_credito).toBe(0);
  });

  it("sin descuento: igual que antes", () => {
    const r = calcularCancelacionCliente({
      precio_base: 70.2,
      precio_total: 70.2,
      pct: 100,
      hoursUntilStart: 200,
    });
    expect(r.reembolso_bruto).toBe(70.2);
    expect(r.reembolso_tarjeta).toBe(70.2);
  });

  it("crédito + descuento a la vez: tarjeta ≤ cobrado", () => {
    const r = calcularCancelacionCliente({
      precio_base: 70.2,
      precio_total: 70.2,
      pct: 100,
      hoursUntilStart: 200,
      credito_aplicado: 10,
      descuento_alojamiento_aplicado: 5,
    });
    expect(r.pagado_cliente).toBe(65.2);
    expect(r.importe_tarjeta).toBe(55.2);
    expect(r.reembolso_bruto).toBe(65.2);
    expect(r.reembolso_credito).toBe(10);
    expect(r.reembolso_tarjeta).toBe(55.2);
    expect(r.reembolso_tarjeta).toBeLessThanOrEqual(r.importe_tarjeta);
  });

  it("preview desde booking (historial/detalle) incluye descuento", () => {
    const r = previewCancelacionClienteDesdeBooking(
      {
        precio_total: 70.2,
        precio_base: 70.2,
        credito_aplicado: 0,
        descuento_alojamiento_aplicado: 5,
        services: { vertical: "alojamiento" },
      },
      { pct: 100, hoursUntilStart: 200, vertical: "alojamiento" },
    );
    expect(r.reembolso_bruto).toBe(65.2);
    expect(r.reembolso_tarjeta).toBe(65.2);
  });
});

describe("i18n confirmación cancelación cliente", () => {
  it("muestra importe y aviso de comisión en ES/EN", () => {
    const es = translations.es.reserva.confirmarCancelarCliente("100,00 €", {
      comisionNoDevuelta: true,
    });
    expect(es).toContain("100,00 €");
    expect(es).toMatch(/comisión de gestión/i);
    expect(es).toMatch(/7 días/i);

    const en = translations.en.reserva.confirmarCancelarCliente("100.00 €", {
      comisionNoDevuelta: true,
    });
    expect(en).toContain("100.00 €");
    expect(en).toMatch(/management fee/i);
    expect(en).toMatch(/7 days/i);
  });
});
