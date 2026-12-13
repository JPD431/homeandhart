import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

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

import ServiceCard from "@/app/components/ServiceCard";

const render = (props) =>
  renderToStaticMarkup(createElement(ServiceCard, props));

describe("ServiceCard etiqueta tipo_proveedor", () => {
  it('servicio particular + perfil profesional → muestra "Particular"', () => {
    const html = render({
      service: {
        id: "svc-1",
        titulo: "Niñera particular",
        vertical: "ninos",
        precio: 15,
        tipo_proveedor: "particular",
        proveedor_id: "p1",
        profiles_public: {
          id: "p1",
          nombre: "Ana",
          apellido: "García",
          tipo_proveedor: "profesional",
        },
      },
      isPreview: true,
      lang: "es",
    });
    expect(html).toContain("Particular");
    expect(html).not.toContain("Profesional");
  });
});
