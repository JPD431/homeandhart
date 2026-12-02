import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PENALIZACION_MIN_EUR,
  PENALIZACION_RATE_EARLY,
  PENALIZACION_RATE_LATE,
  calcularRepartoIndemnizacion,
  formatPenalizacionImporteLabel,
} from "@/app/lib/penalizacion-cancel-proveedor";
import {
  shouldShowProveedorImporteReserva,
  shouldShowProveedorIngresoDetalle,
} from "@/app/lib/booking-display";
import { translations } from "@/app/lib/i18n";

describe("calcularRepartoIndemnizacion", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("más de 48 h con base 100 € → 10 €", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 1, 12, 0, 0));
    const reparto = calcularRepartoIndemnizacion(
      {
        precio_base: 100,
        precio_total: 111,
        tasa_comision_cliente: 0.11,
        fecha_inicio: "2026-06-10",
        hora: null,
      },
      { vertical: "alojamiento" },
    );
    expect(reparto.rate).toBe(PENALIZACION_RATE_EARLY);
    expect(reparto.indemnizacion_total).toBe(10);
    expect(reparto.parte_cliente).toBe(0);
    expect(reparto.parte_plataforma).toBe(10);
  });

  it("más de 48 h con base 20 € → mínimo 5 €", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 1, 12, 0, 0));
    const reparto = calcularRepartoIndemnizacion(
      {
        precio_base: 20,
        precio_total: 20,
        tasa_comision_cliente: 0,
        fecha_inicio: "2026-06-10",
      },
      { vertical: "alojamiento" },
    );
    expect(reparto.indemnizacion_total).toBe(PENALIZACION_MIN_EUR);
    expect(reparto.parte_cliente).toBe(0);
    expect(reparto.parte_plataforma).toBe(5);
  });

  it("menos de 48 h con base 100 € → 25 €", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 9, 12, 0, 0));
    const reparto = calcularRepartoIndemnizacion(
      {
        precio_base: 100,
        precio_total: 114,
        tasa_comision_cliente: 0.14,
        fecha_inicio: "2026-06-10",
      },
      { vertical: "alojamiento" },
    );
    expect(reparto.rate).toBe(PENALIZACION_RATE_LATE);
    expect(reparto.indemnizacion_total).toBe(25);
    expect(reparto.parte_cliente).toBe(0);
    expect(reparto.parte_plataforma).toBe(25);
  });

  it("menos de 48 h con base 10 € → mínimo 5 €", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 9, 18, 0, 0));
    const reparto = calcularRepartoIndemnizacion(
      {
        precio_base: 10,
        precio_total: 11,
        tasa_comision_cliente: 0.1,
        fecha_inicio: "2026-06-10",
        hora: "10:00",
      },
      { vertical: "ninos" },
    );
    expect(reparto.rate).toBe(PENALIZACION_RATE_LATE);
    expect(reparto.indemnizacion_total).toBe(PENALIZACION_MIN_EUR);
    expect(reparto.parte_cliente).toBe(0);
    expect(reparto.parte_plataforma).toBe(5);
  });

  it("sin fecha de inicio → 25 % (o mínimo) y parte_cliente 0", () => {
    const reparto = calcularRepartoIndemnizacion(
      { precio_base: 100, precio_total: 100, tasa_comision_cliente: 0 },
      { vertical: "alojamiento" },
    );
    expect(reparto.rate).toBe(PENALIZACION_RATE_LATE);
    expect(reparto.indemnizacion_total).toBe(25);
    expect(reparto.parte_cliente).toBe(0);
    expect(reparto.parte_plataforma).toBe(reparto.indemnizacion_total);
  });

  it("niñera usa hora real (getServiceStartDateTime), no 12:00 fijas", () => {
    vi.useFakeTimers();
    // 10:00 del día anterior → 26 h hasta las 12:00, pero 24 h hasta las 10:00
    vi.setSystemTime(new Date(2026, 5, 9, 10, 0, 0));
    const conHora = calcularRepartoIndemnizacion(
      {
        precio_base: 100,
        precio_total: 111,
        tasa_comision_cliente: 0.11,
        fecha_inicio: "2026-06-10",
        hora: "10:00",
      },
      { vertical: "ninos" },
    );
    expect(conHora.hours_until).toBe(24);
    expect(conHora.rate).toBe(PENALIZACION_RATE_LATE);
    expect(conHora.indemnizacion_total).toBe(25);

    // Misma fecha a las 12:00 locales de alojamiento (≥ 48 h desde 1 junio)
    vi.setSystemTime(new Date(2026, 5, 1, 0, 0, 0));
    const earlyNinos = calcularRepartoIndemnizacion(
      {
        precio_base: 100,
        precio_total: 111,
        tasa_comision_cliente: 0.11,
        fecha_inicio: "2026-06-10",
        hora: "18:00",
      },
      { vertical: "ninos" },
    );
    expect(earlyNinos.hours_until).toBeGreaterThanOrEqual(48);
    expect(earlyNinos.rate).toBe(PENALIZACION_RATE_EARLY);
    expect(earlyNinos.indemnizacion_total).toBe(10);
  });

  it("nunca supera la base (base < mínimo)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 9, 12, 0, 0));
    const reparto = calcularRepartoIndemnizacion(
      {
        precio_base: 3,
        precio_total: 3,
        tasa_comision_cliente: 0,
        fecha_inicio: "2026-06-10",
      },
      { vertical: "alojamiento" },
    );
    expect(reparto.indemnizacion_total).toBe(3);
    expect(reparto.parte_cliente).toBe(0);
    expect(reparto.parte_plataforma).toBe(3);
  });
});

describe("formatPenalizacionImporteLabel + confirm i18n", () => {
  it("formatea es/en", () => {
    expect(formatPenalizacionImporteLabel(5, "es")).toBe("5,00 €");
    expect(formatPenalizacionImporteLabel(5, "en")).toBe("5.00 €");
    expect(formatPenalizacionImporteLabel(12.5, "es")).toBe("12,50 €");
  });

  it("el confirm del dashboard/reserva incluye el importe exacto", () => {
    const importe = formatPenalizacionImporteLabel(5, "es");
    expect(translations.es.dashboard.confirmarCancelarProveedor(importe)).toContain(
      "penalización de 5,00 €",
    );
    expect(translations.es.dashboard.confirmarCancelarProveedor(importe)).toContain(
      "100 %",
    );
    expect(translations.es.reserva.confirmarCancelarProveedor(importe)).toContain(
      "5,00 €",
    );
    const en = formatPenalizacionImporteLabel(5, "en");
    expect(translations.en.dashboard.confirmarCancelarProveedor(en)).toContain(
      "penalty of 5.00 €",
    );
    expect(translations.en.reserva.confirmarCancelarProveedor(en)).toContain(
      "5.00 €",
    );
  });
});

describe("shouldShowProveedorImporteReserva", () => {
  it("solo pendiente / confirmada / completada", () => {
    expect(shouldShowProveedorImporteReserva({ estado: "pendiente" })).toBe(true);
    expect(shouldShowProveedorImporteReserva({ estado: "confirmada" })).toBe(true);
    expect(shouldShowProveedorImporteReserva({ estado: "completada" })).toBe(true);
    expect(shouldShowProveedorImporteReserva({ estado: "cancelada" })).toBe(false);
    expect(
      shouldShowProveedorImporteReserva({ estado: "cancelada_proveedor" }),
    ).toBe(false);
    expect(
      shouldShowProveedorImporteReserva({ estado: "cancelada_garantia" }),
    ).toBe(false);
    expect(shouldShowProveedorImporteReserva({ estado: "incidencia" })).toBe(
      false,
    );
  });
});

describe("shouldShowProveedorIngresoDetalle", () => {
  it("oculta ingreso en canceladas (cliente o proveedor)", () => {
    expect(shouldShowProveedorIngresoDetalle({ estado: "confirmada" })).toBe(
      true,
    );
    expect(shouldShowProveedorIngresoDetalle({ estado: "cancelada" })).toBe(
      false,
    );
    expect(
      shouldShowProveedorIngresoDetalle({ estado: "cancelada_proveedor" }),
    ).toBe(false);
    expect(
      shouldShowProveedorIngresoDetalle({ estado: "cancelada_garantia" }),
    ).toBe(false);
  });
});

describe("i18n penalización en detalle", () => {
  it("incluye importe o mensaje sin importe", () => {
    expect(translations.es.reserva.penalizacionAplicada("5,00 €")).toBe(
      "Penalización aplicada: 5,00 €, que se descontará de tus próximos pagos",
    );
    expect(translations.en.reserva.penalizacionAplicada("5.00 €")).toContain(
      "5.00 €",
    );
    expect(translations.es.reserva.penalizacionAplicadaSinImporte).toMatch(
      /penalización/i,
    );
    expect(translations.en.reserva.penalizacionAplicadaSinImporte).toMatch(
      /penalty/i,
    );
  });
});
