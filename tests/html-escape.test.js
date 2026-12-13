import { describe, expect, it } from "vitest";
import { escapeHtml } from "@/app/lib/html-escape";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("escapeHtml", () => {
  it("escapa script e img onerror", () => {
    expect(escapeHtml('<script>alert(1)</script>')).toBe(
      "&lt;script&gt;alert(1)&lt;/script&gt;",
    );
    expect(escapeHtml('<img onerror="alert(1)" src=x>')).toBe(
      "&lt;img onerror=&quot;alert(1)&quot; src=x&gt;",
    );
  });

  it("escapa ampersand y comillas", () => {
    expect(escapeHtml(`Tom & Jerry's "house"`)).toBe(
      "Tom &amp; Jerry&#39;s &quot;house&quot;",
    );
  });

  it("null/undefined → cadena vacía", () => {
    expect(escapeHtml(null)).toBe("");
    expect(escapeHtml(undefined)).toBe("");
  });
});

describe("platform-email-dispatch usa escapeHtml en texto de usuario", () => {
  const src = readFileSync(
    join(process.cwd(), "app/lib/platform-email-dispatch.js"),
    "utf8",
  );

  it("importa escapeHtml y escapa mensaje / preview / descripción", () => {
    expect(src).toMatch(/from ["']@\/app\/lib\/html-escape["']/);
    expect(src).toMatch(/escapeHtml\(/);
    expect(src).toMatch(/escapeHtml\(data\.mensaje/);
    expect(src).toMatch(/escapeHtml\(preview\)|escapeHtml\(mensajePreview/);
  });

  it("un mensaje con <script> no queda crudo junto a Mensaje del cliente", () => {
    // El template debe pasar por escapeHtml, no interpolar data.mensaje a pelo
    expect(src).not.toMatch(
      /Mensaje del cliente:<\/strong> \$\{data\.mensaje\}/,
    );
    expect(src).not.toMatch(/Tu mensaje:<\/strong> \$\{data\.mensaje\}/);
  });
});
