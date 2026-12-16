import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildPagoDesglose,
  buildPagoDesgloseFromBooking,
  formatJustificanteDate,
} from "@/app/lib/pago-desglose";
import { buildJustificanteHtml } from "@/app/lib/justificante-html";
import { getCancelRefundBreakdown } from "@/app/lib/booking-display";
import { translations } from "@/app/lib/i18n";

describe("buildPagoDesglose — líneas suman el total", () => {
  it("alojamiento: sin comisión, con descuento", () => {
    const d = buildPagoDesglose({
      servicio: 100,
      comision: 0,
      descuento: 5,
      credito: 0,
      totalAPagar: 95,
    });
    expect(d.matches).toBe(true);
    expect(d.lines.map((l) => l.key)).toEqual(["servicio", "descuento"]);
    expect(d.comision).toBe(0);
    expect(d.totalAPagar).toBe(95);
  });

  it("mascotas: con comisión cliente 10%", () => {
    const d = buildPagoDesglose({
      servicio: 50,
      comision: 5,
      descuento: 0,
      credito: 0,
      totalAPagar: 55,
    });
    expect(d.matches).toBe(true);
    expect(d.lines.some((l) => l.key === "comision")).toBe(true);
    expect(d.lines.find((l) => l.key === "comision").amount).toBe(5);
  });

  it("niñeras: con comisión y crédito", () => {
    const d = buildPagoDesglose({
      servicio: 80,
      comision: 8.8,
      descuento: 0,
      credito: 20,
      totalAPagar: 68.8,
    });
    expect(d.matches).toBe(true);
    expect(d.lines.map((l) => l.key)).toEqual([
      "servicio",
      "comision",
      "credito",
    ]);
  });

  it("alojamiento + descuento + crédito", () => {
    const d = buildPagoDesglose({
      servicio: 120,
      comision: 0,
      descuento: 5,
      credito: 30,
      totalAPagar: 85,
    });
    expect(d.matches).toBe(true);
    expect(d.lines.some((l) => l.key === "comision")).toBe(false);
  });

  it("from booking: comisión = precio_total − precio_base", () => {
    const d = buildPagoDesgloseFromBooking({
      precio_base: 100,
      precio_total: 111,
      credito_aplicado: 10,
      descuento_alojamiento_aplicado: 0,
      tasa_comision_cliente: 0.11,
    });
    expect(d.comision).toBe(11);
    expect(d.matches).toBe(true);
    expect(d.totalAPagar).toBe(101);
  });
});

describe("comisión nunca con porcentaje en UI/i18n nuevos", () => {
  it("etiquetas de desglose no incluyen %", () => {
    expect(translations.es.reservar.desgloseComision).toBe(
      "Comisión Home & Heart",
    );
    expect(translations.en.reservar.desgloseComision).toBe("Home & Heart fee");
    expect(translations.es.reservar.desgloseComision).not.toMatch(/%/);
    expect(translations.es.reservar.descuentoHomeHeart(5)).toBe(
      "Descuento Home & Heart: −5.00 €",
    );
    expect(translations.es.reservar.descuentoHomeHeart(5)).not.toMatch(/%/);
  });

  it("pantalla de pago muestra comisión en euros e IVA sin %", () => {
    const src = readFileSync(
      join(process.cwd(), "app/[lang]/reservar/[serviceId]/page.js"),
      "utf8",
    );
    const start = src.indexOf('data-testid="pago-desglose"');
    const end = src.indexOf("{precioListo && priceSummary.total > 0 && (", start + 10);
    const block = src.slice(start, end > start ? end : start + 3500);
    expect(block).toMatch(/desgloseComision/);
    expect(block).toMatch(/ivaNota/);
    expect(block).toMatch(/priceSummary\.commission\.toFixed\(2\)/);
    expect(block).toMatch(/pago-desglose-detalle/);
    expect(block).not.toMatch(/desglosePrecio/);
    expect(block).not.toMatch(/tasa_comision|%\s*\)/);
  });
});

describe("justificante fechas es/en", () => {
  it("formatea dd/mm/aaaa y mm/dd/yyyy", () => {
    expect(formatJustificanteDate("2026-03-09", "es")).toBe("09/03/2026");
    expect(formatJustificanteDate("2026-03-09", "en")).toBe("03/09/2026");
    expect(formatJustificanteDate("2026-03-09T12:00:00Z", "es")).toBe(
      "09/03/2026",
    );
  });

  it("HTML incluye desglose y respeta idioma", () => {
    const booking = {
      created_at: "2026-03-09T10:00:00Z",
      fecha_inicio: "2026-04-01",
      fecha_fin: "2026-04-03",
      estado: "completada",
      precio_base: 100,
      precio_total: 100,
      credito_aplicado: 0,
      descuento_alojamiento_aplicado: 5,
      duracion_horas: null,
      profiles: { nombre: "Ana", apellido: "López" },
      services: {
        titulo: "Casa rural",
        vertical: "alojamiento",
        cancellation_policy: "flexible",
        tipo_proveedor: "particular",
        profiles: { nombre: "Luis", apellido: "Pérez", tipo_proveedor: "particular" },
      },
    };
    const es = buildJustificanteHtml({
      booking,
      bookingId: "abcdef12-0000-4000-8000-000000000001",
      clienteEmail: "a@b.com",
      lang: "es",
    });
    expect(es).toMatch(/09\/03\/2026/);
    expect(es).toMatch(/Servicio/);
    expect(es).toMatch(/Descuento Home &amp; Heart|Descuento Home & Heart/);
    expect(es).toMatch(/Cancelación flexible/);
    expect(es).toMatch(/no sustituye a una factura fiscal/);
    expect(es).toMatch(/Descuento Home &amp; Heart/);
    expect(es).not.toMatch(/Comisión Home & Heart.*%/);
    expect(es).not.toMatch(/Home & Heart fee.*%/);

    const en = buildJustificanteHtml({
      booking,
      bookingId: "abcdef12-0000-4000-8000-000000000001",
      clienteEmail: "a@b.com",
      lang: "en",
    });
    expect(en).toMatch(/03\/09\/2026/);
    expect(en).toMatch(/Service/);
    expect(en).toMatch(/Flexible cancellation/);
    expect(en).toMatch(/does not replace a tax invoice/);
  });
});

describe("reembolso parcial: devuelto + retenido = pagado", () => {
  it("desglose coherente con tarjeta y crédito", () => {
    const breakdown = getCancelRefundBreakdown({
      estado: "cancelada",
      precio_total: 110,
      descuento_alojamiento_aplicado: 0,
      reembolso_cliente_total: 70,
      reembolso_cliente_pct: 50,
      reembolso_cliente_credito: 20,
      reembolso_estado: "completado",
      precio_base: 100,
      tasa_comision_cliente: 0.1,
    });
    expect(breakdown).not.toBeNull();
    expect(breakdown.pagado).toBe(110);
    expect(breakdown.reembolsoTotal).toBe(70);
    expect(breakdown.retenido).toBe(40);
    expect(breakdown.reembolsoCredito).toBe(20);
    expect(breakdown.reembolsoTarjeta).toBe(50);
    expect(
      Math.round((breakdown.reembolsoTotal + breakdown.retenido) * 100) / 100,
    ).toBe(breakdown.pagado);
  });
});
