import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { translations } from "@/app/lib/i18n";
import {
  UBICACION_MAX_LEN,
  buildReportDescripcion,
  normalizeUbicacion,
  prepareReportDescripcion,
  resolveNotificanteFromAuth,
} from "@/app/lib/report-notificacion";

const ROOT = process.cwd();

describe("resolveNotificanteFromAuth", () => {
  it("usa nombre/correo de la cuenta e ignora los del body", () => {
    const r = resolveNotificanteFromAuth({
      nombreAuth: "Ana Pérez",
      correoAuth: "ana@example.com",
      body: {
        nombre: "Falso",
        correo: "falso@evil.com",
        notificante_nombre: "Hack",
        notificante_correo: "hack@evil.com",
        email: "otro@evil.com",
      },
    });
    expect(r).toEqual({
      nombre: "Ana Pérez",
      correo: "ana@example.com",
    });
  });

  it("fallback si faltan datos de auth", () => {
    expect(
      resolveNotificanteFromAuth({
        nombreAuth: null,
        correoAuth: "  ",
        body: { nombre: "Cliente" },
      }),
    ).toEqual({ nombre: "Usuario", correo: "" });
  });
});

describe("normalizeUbicacion", () => {
  it("rechaza vacío o no string → 400", () => {
    expect(normalizeUbicacion("").ok).toBe(false);
    expect(normalizeUbicacion("   ").status).toBe(400);
    expect(normalizeUbicacion(null).status).toBe(400);
    expect(normalizeUbicacion(undefined).error).toMatch(/contenido/i);
  });

  it("rechaza más de 500 caracteres", () => {
    const r = normalizeUbicacion("x".repeat(UBICACION_MAX_LEN + 1));
    expect(r.ok).toBe(false);
    expect(r.status).toBe(400);
    expect(r.error).toMatch(/500/);
  });

  it("acepta y recorta espacios", () => {
    expect(normalizeUbicacion("  https://homeandheart.es/es/anuncio/1  ")).toEqual({
      ok: true,
      ubicacion: "https://homeandheart.es/es/anuncio/1",
    });
  });
});

describe("buildReportDescripcion / prepareReportDescripcion", () => {
  it("antepone bloque Notifica / Ubicación a la descripción del usuario", () => {
    const text = buildReportDescripcion({
      notificanteNombre: "Ana Pérez",
      notificanteCorreo: "ana@example.com",
      ubicacion: "https://example.com/perfil",
      descripcionUsuario: "Contenido ofensivo en la bio.",
    });
    expect(text).toBe(
      "Notifica: Ana Pérez <ana@example.com>\nUbicación: https://example.com/perfil\n\nContenido ofensivo en la bio.",
    );
  });

  it("prepareReportDescripcion: falta ubicacion → 400; ignora nombre/correo cliente", () => {
    const sinUbicacion = prepareReportDescripcion({
      body: {
        descripcion: "Algo ilegal",
        nombre: "Fake",
        correo: "fake@evil.com",
      },
      nombreAuth: "Real User",
      correoAuth: "real@homeandheart.es",
    });
    expect(sinUbicacion.ok).toBe(false);
    expect(sinUbicacion.status).toBe(400);

    const ok = prepareReportDescripcion({
      body: {
        descripcion: "Algo ilegal",
        ubicacion: "https://homeandheart.es/es/proveedor/x",
        nombre: "Fake",
        correo: "fake@evil.com",
        notificante_nombre: "Fake2",
      },
      nombreAuth: "Real User",
      correoAuth: "real@homeandheart.es",
    });
    expect(ok.ok).toBe(true);
    expect(ok.descripcion).toContain("Notifica: Real User <real@homeandheart.es>");
    expect(ok.descripcion).toContain(
      "Ubicación: https://homeandheart.es/es/proveedor/x",
    );
    expect(ok.descripcion).toContain("Algo ilegal");
    expect(ok.descripcion).not.toContain("Fake");
    expect(ok.descripcion).not.toContain("fake@evil.com");
  });
});

describe("i18n denuncia notificante", () => {
  it("es/en tienen etiquetas de notificante y ubicación", () => {
    expect(translations.es.declaraciones.notificasComo).toBe("Notificas como");
    expect(translations.es.declaraciones.notificasComoNota).toBe(
      "Estos datos se incluyen en la notificación.",
    );
    expect(translations.es.declaraciones.ubicacionLabel).toBe(
      "¿Dónde está el contenido? (enlace o descripción)",
    );
    expect(translations.en.declaraciones.notificasComo).toBe(
      "You are reporting as",
    );
    expect(translations.en.declaraciones.notificasComoNota).toBe(
      "These details are included in the notice.",
    );
    expect(translations.en.declaraciones.ubicacionLabel).toBe(
      "Where is the content? (link or description)",
    );
    // Casilla de buena fe intacta
    expect(translations.es.declaraciones.reporte).toBe(
      "Declaro de buena fe que la información de esta notificación es exacta y completa.",
    );
  });

  it("botón y modal usan Denunciar / Report content (no incidencias)", () => {
    expect(translations.es.declaraciones.reportarBtn).toBe("Denunciar");
    expect(translations.es.declaraciones.denunciarModalTitulo).toBe(
      "Denunciar",
    );
    expect(translations.es.declaraciones.enviarReporte).toBe("Enviar denuncia");
    expect(translations.es.declaraciones.reportarPrefijo).toBe(
      "¿Algo va mal?",
    );
    expect(translations.en.declaraciones.reportarBtn).toBe("Report content");
    expect(translations.en.declaraciones.denunciarModalTitulo).toBe("Report");
    expect(translations.en.declaraciones.enviarReporte).toBe("Submit report");

    const incidenciaForm = readFileSync(
      join(ROOT, "app/components/ReportarIncidenciaForm.js"),
      "utf8",
    );
    expect(incidenciaForm).toContain('buttonLabel = "Reportar incidencia"');
    expect(incidenciaForm).toContain("Reportar incidencia");
  });
});

describe("integración fuentes (API / modal / incidencias)", () => {
  it("POST /api/reports usa prepareReportDescripcion + resolvers de auth", () => {
    const route = readFileSync(
      join(ROOT, "app/api/reports/route.js"),
      "utf8",
    );
    expect(route).toContain("prepareReportDescripcion");
    expect(route).toContain("resolverNombreUsuario");
    expect(route).toContain("resolverEmailUsuario");
    expect(route).toContain("report-notificacion");
    expect(route).toMatch(/prepareReportDescripcion\(\{\s*body/);
    // No debe tomar nombre/correo del body para el bloque
    expect(route).not.toMatch(/body\?\.(nombre|correo|email|notificante)/);
  });

  it("ReportarModal pide ubicacion y muestra Notificas como", () => {
    const modal = readFileSync(
      join(ROOT, "app/components/ReportarModal.js"),
      "utf8",
    );
    expect(modal).toContain("report-ubicacion");
    expect(modal).toContain("ubicacion");
    expect(modal).toContain("notificasComo");
    expect(modal).toContain("window.location.href");
    expect(modal).toContain("d?.reporte");
    expect(modal).toContain("denunciarModalTitulo");
    expect(modal).toContain('"Enviar denuncia"');
    expect(modal).toContain(
      "Declaro de buena fe que la información de esta notificación es exacta y completa.",
    );
  });

  it("incidencias de reserva no cambian (Reportado por …)", () => {
    const incidencia = readFileSync(
      join(ROOT, "app/lib/booking-incidencia.js"),
      "utf8",
    );
    expect(incidencia).toContain(
      "descripcion: `Reportado por ${reporterRol}: ${descripcion}`",
    );
    expect(incidencia).not.toContain("Notifica:");
    expect(incidencia).not.toContain("prepareReportDescripcion");
  });

  it("admin y email siguen mostrando reports.descripcion tal cual", () => {
    const admin = readFileSync(
      join(ROOT, "app/[lang]/admin/page.js"),
      "utf8",
    );
    expect(admin).toContain("{report.descripcion}");
    expect(admin).toContain("{inc.reporte.descripcion}");

    const reportsRoute = readFileSync(
      join(ROOT, "app/api/reports/route.js"),
      "utf8",
    );
    expect(reportsRoute).toMatch(
      /descripcion: `Nuevo reporte \(\$\{tipo\}\)[\s\S]*\$\{descripcion\}`/,
    );
  });
});
