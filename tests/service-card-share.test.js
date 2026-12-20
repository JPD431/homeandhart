import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("@/app/lib/LangContext", () => ({
  useLang: () => ({ lang: "es" }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push() {}, refresh() {} }),
}));
vi.mock("@/app/lib/supabase", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: null } }) },
    from: () => ({
      delete: () => ({ eq: () => ({ eq: async () => ({}) }) }),
      insert: async () => ({}),
    }),
  },
}));
vi.mock("@/app/lib/native-features", () => ({
  canShareContent: () => true,
  shareContent: async () => ({ ok: true, method: "web-share" }),
}));

import ServiceCard from "@/app/components/ServiceCard";

const baseService = {
  id: "svc-1",
  titulo: "Casa en Madrid",
  vertical: "alojamiento",
  precio: 80,
  proveedor_id: "p1",
  profiles_public: {
    id: "p1",
    nombre: "Ana",
    apellido: "García",
  },
};

describe("ServiceCard compartir", () => {
  it("cablea NativeShareButton con URL de ficha del proveedor", () => {
    const src = readFileSync(
      join(process.cwd(), "app/components/ServiceCard.js"),
      "utf8",
    );
    expect(src).toMatch(/NativeShareButton/);
    expect(src).toMatch(/\/proveedor\/\$\{profile\.id\}/);
    expect(src).toMatch(/h-11 w-11/);
    expect(src).toMatch(/preventDefault|stopPropagation/);
  });

  it("NativeShareButton detiene la propagación del clic", () => {
    const src = readFileSync(
      join(process.cwd(), "app/components/NativeShareButton.js"),
      "utf8",
    );
    expect(src).toMatch(/e\.preventDefault\(\)/);
    expect(src).toMatch(/e\.stopPropagation\(\)/);
    expect(src).toMatch(/aria-label/);
  });

  it("en preview no monta el botón de compartir", () => {
    const html = renderToStaticMarkup(
      createElement(ServiceCard, {
        service: baseService,
        isPreview: true,
        lang: "es",
        t: {
          buscar: {
            compartirAria: "Compartir perfil del proveedor",
            compartirTexto: (n) => `Mira el perfil de ${n}`,
          },
        },
      }),
    );
    expect(html).not.toMatch(/Compartir perfil del proveedor/);
  });

  it("i18n incluye aria-label de compartir en es y en", () => {
    const src = readFileSync(join(process.cwd(), "app/lib/i18n.js"), "utf8");
    expect(src).toMatch(/compartirAria:\s*"Compartir perfil del proveedor"/);
    expect(src).toMatch(/compartirAria:\s*"Share provider profile"/);
    expect(src).not.toMatch(/usarCamaraGaleria/);
  });
});
