import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { translations } from "@/app/lib/i18n";
import { escapeHtml } from "@/app/lib/html-escape";

describe("privacidad texto libre", () => {
  it("migración oculta descripcion de clientes en profiles_public", () => {
    const sql = readFileSync(
      join(
        process.cwd(),
        "supabase/migrations/20261213250000_profiles_public_descripcion_proveedor.sql",
      ),
      "utf8",
    );
    expect(sql).toMatch(/WHEN role = 'proveedor' THEN descripcion/i);
    expect(sql).toMatch(/ELSE NULL\s+END AS descripcion/i);
    expect(sql).toMatch(/suspendido_cancelaciones/);
    expect(sql).toMatch(/nombre_comercial/);
  });

  it("placeholder bio cliente ya no invita a describir hijos", () => {
    expect(translations.es.editarPerfil.cuentanosPlaceholder).not.toMatch(
      /hijos|familia con/i,
    );
    expect(translations.en.editarPerfil.cuentanosPlaceholder).not.toMatch(
      /children|family with/i,
    );
    expect(translations.es.editarPerfil.cuentanosAvisoSalud).toMatch(/salud/i);
    expect(translations.en.editarPerfil.cuentanosAvisoSalud).toMatch(/health/i);
  });

  it("aviso multi-proveedor ES/EN y en reservar", () => {
    expect(translations.es.reservar.avisoMensajeMultiProveedor).toMatch(
      /todos los proveedores/i,
    );
    expect(translations.en.reservar.avisoMensajeMultiProveedor).toMatch(
      /all providers/i,
    );
    const src = readFileSync(
      join(process.cwd(), "app/[lang]/reservar/[serviceId]/page.js"),
      "utf8",
    );
    expect(src).toMatch(/avisoMensajeMultiProveedor/);
    expect(src).toMatch(/proveedor_id/);
  });

  it("avisoMensajeLibre bajo incidencia, reporte, reseña y referencia", () => {
    for (const rel of [
      "app/components/ReportarIncidenciaForm.js",
      "app/components/ReportarModal.js",
      "app/[lang]/resena/[bookingId]/page.js",
      "app/[lang]/referencias/[token]/page.js",
    ]) {
      const src = readFileSync(join(process.cwd(), rel), "utf8");
      expect(src).toMatch(/avisoMensajeLibre/);
    }
  });

  it("mensaje con payload XSS sale escapado vía escapeHtml", () => {
    const raw = '<script>alert(1)</script><img onerror=alert(1) src=x>';
    const out = escapeHtml(raw);
    expect(out).not.toMatch(/<script>/i);
    expect(out).not.toMatch(/<img/i);
    expect(out).toContain("&lt;script&gt;");
    expect(out).toContain("&lt;img onerror=alert(1) src=x&gt;");
  });
});
