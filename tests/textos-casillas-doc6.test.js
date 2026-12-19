import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { translations } from "@/app/lib/i18n";

const OLD_SNIPPETS = [
  "Declaro que lo que cuento es veraz",
  "Declaro que presento este reporte de buena fe",
  "Declaro que esta reseña se basa en mi experiencia real con este servicio",
  "He revisado el precio, la comisión, la forma de pago y la política de cancelación",
  "Solicito que Home & Heart intermedie de inmediato en esta reserva",
  "Solicito que la prestación comience antes de que termine el plazo de desistimiento",
  "I declare that what I describe is truthful",
  "I declare that I am submitting this report in good faith",
  "I declare that this review is based on my real experience with this service",
  "I have reviewed the price, the fee, the payment method and the cancellation policy",
  "I request that Home & Heart mediate immediately in this booking",
  "I request that the service begin before the 14-day withdrawal period ends and I understand I may lose that right",
];

const NEW_ES = {
  incidencia:
    "Declaro que la información y las pruebas que aporto son veraces. Entiendo que el pago quedará retenido mientras se revisa la Incidencia.",
  reporte:
    "Declaro de buena fe que la información de esta notificación es exacta y completa.",
  resena: "Mi valoración se basa en mi experiencia real con esta Reserva.",
  revision:
    "He revisado el precio total, la comisión de servicio, la forma de pago y la modalidad de cancelación de esta reserva y las acepto.",
  intermediacion:
    "Solicito que Home & Heart preste de inmediato su servicio de intermediación y entiendo que, una vez confirmada la reserva, no podré desistir respecto de la comisión de servicio, sin perjuicio de la Política de cancelaciones.",
  desistimiento:
    "Solicito que el servicio comience antes de que termine el plazo de desistimiento de 14 días. Entiendo que, si desisto, deberé pagar la parte ya prestada y que perderé el derecho de desistimiento cuando el servicio se haya prestado por completo.",
};

const NEW_EN = {
  incidencia:
    "I declare that the information and evidence I provide are truthful. I understand that payment will remain held while the Incident is reviewed.",
  reporte:
    "I declare in good faith that the information in this notice is accurate and complete.",
  resena: "My review is based on my real experience with this Booking.",
  revision:
    "I have reviewed the total price, the service fee, the payment method and the cancellation terms of this booking and I accept them.",
  intermediacion:
    "I request that Home & Heart provide its intermediation service immediately and I understand that, once the booking is confirmed, I will not be able to withdraw with respect to the service fee, without prejudice to the Cancellation Policy.",
  desistimiento:
    "I request that the service begin before the 14-day withdrawal period ends. I understand that, if I withdraw, I must pay for the part already provided and that I will lose the right of withdrawal once the service has been fully provided.",
};

const FILES_WITH_FALLBACKS = [
  "app/components/ReportarIncidenciaForm.js",
  "app/components/ReportarModal.js",
  "app/[lang]/confirmar-servicio/[bookingId]/page.js",
  "app/[lang]/resena/[bookingId]/page.js",
  "app/[lang]/reservar/[serviceId]/page.js",
];

describe("textos casillas doc 6", () => {
  it("i18n es/en tienen los literales nuevos", () => {
    expect(translations.es.declaraciones.incidencia).toBe(NEW_ES.incidencia);
    expect(translations.es.declaraciones.reporte).toBe(NEW_ES.reporte);
    expect(translations.es.declaraciones.resena).toBe(NEW_ES.resena);
    expect(translations.es.reservar.casillaRevisionPrecioPago).toBe(
      NEW_ES.revision,
    );
    expect(translations.es.reservar.casillaIntermediacionInmediata).toBe(
      NEW_ES.intermediacion,
    );
    expect(translations.es.reservar.casillaDesistimientoInicioAnticipado).toBe(
      NEW_ES.desistimiento,
    );
    expect(translations.es.reservar.pagarYReservar).toBe("Pagar y reservar");

    expect(translations.en.declaraciones.incidencia).toBe(NEW_EN.incidencia);
    expect(translations.en.declaraciones.reporte).toBe(NEW_EN.reporte);
    expect(translations.en.declaraciones.resena).toBe(NEW_EN.resena);
    expect(translations.en.reservar.casillaRevisionPrecioPago).toBe(
      NEW_EN.revision,
    );
    expect(translations.en.reservar.casillaIntermediacionInmediata).toBe(
      NEW_EN.intermediacion,
    );
    expect(translations.en.reservar.casillaDesistimientoInicioAnticipado).toBe(
      NEW_EN.desistimiento,
    );
  });

  it("no quedan textos antiguos en i18n ni en fallbacks de componentes", () => {
    const sources = [
      join(process.cwd(), "app/lib/i18n.js"),
      ...FILES_WITH_FALLBACKS.map((p) => join(process.cwd(), p)),
    ].map((p) => readFileSync(p, "utf8"));

    for (const old of OLD_SNIPPETS) {
      for (const src of sources) {
        expect(src).not.toContain(old);
      }
    }
  });

  it("fallbacks de componentes coinciden con los literales nuevos (es)", () => {
    const incidenciaSrc = readFileSync(
      join(process.cwd(), "app/components/ReportarIncidenciaForm.js"),
      "utf8",
    );
    expect(incidenciaSrc).toContain(NEW_ES.incidencia);

    const reporteSrc = readFileSync(
      join(process.cwd(), "app/components/ReportarModal.js"),
      "utf8",
    );
    expect(reporteSrc).toContain(NEW_ES.reporte);

    const resenaSrc = readFileSync(
      join(process.cwd(), "app/[lang]/resena/[bookingId]/page.js"),
      "utf8",
    );
    expect(resenaSrc).toContain(NEW_ES.resena);

    const reservarSrc = readFileSync(
      join(process.cwd(), "app/[lang]/reservar/[serviceId]/page.js"),
      "utf8",
    );
    expect(reservarSrc).toContain(NEW_ES.revision);
    // En JSX la frase de intermediación se parte: texto + <Link> + "."
    const intermediacionHastaLink =
      "Solicito que Home & Heart preste de inmediato su servicio de intermediación y entiendo que, una vez confirmada la reserva, no podré desistir respecto de la comisión de servicio, sin perjuicio de la ";
    expect(reservarSrc).toContain(intermediacionHastaLink);
    expect(reservarSrc).toContain('"Política de cancelaciones"');
    expect(reservarSrc).toContain(NEW_ES.desistimiento);
    expect(reservarSrc).toMatch(/pagarYReservar.*Pagar y reservar/);
  });
});
