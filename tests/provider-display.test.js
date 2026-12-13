import { describe, expect, it } from "vitest";
import { normalizeNifCif } from "@/app/lib/nif-cif";
import { profileNeedsProviderDeclarations } from "@/app/lib/provider-declarations";
import {
  formatProviderCardName,
  formatProviderPublicName,
  normalizeNombreComercial,
  providerTipoLabel,
  resolveProveedorPublicTipo,
  resolveServiceTipoProveedor,
} from "@/app/lib/provider-display";
import {
  COMMISSION_BY_VERTICAL,
  getProviderCommissionRate,
  getProviderPayoutFactor,
} from "@/app/lib/comisiones-vertical";

describe("normalizeNombreComercial", () => {
  it("vacío → null", () => {
    expect(normalizeNombreComercial("")).toEqual({
      ok: true,
      nombre_comercial: null,
    });
    expect(normalizeNombreComercial("   ")).toEqual({
      ok: true,
      nombre_comercial: null,
    });
  });

  it("acepta valor recortado", () => {
    expect(normalizeNombreComercial("  Casa Luna  ")).toEqual({
      ok: true,
      nombre_comercial: "Casa Luna",
    });
  });

  it("rechaza más de 120 caracteres", () => {
    expect(normalizeNombreComercial("a".repeat(121)).ok).toBe(false);
  });
});

describe("formatProviderPublicName", () => {
  it("sin comercial: solo nombre", () => {
    expect(
      formatProviderPublicName({ nombre: "Ana", apellido: "García" }),
    ).toBe("Ana García");
  });

  it("con comercial: Comercial (Nombre Apellido)", () => {
    expect(
      formatProviderPublicName({
        nombre: "Ana",
        apellido: "García",
        nombre_comercial: "Casa Luna",
      }),
    ).toBe("Casa Luna (Ana García)");
  });
});

describe("providerTipoLabel", () => {
  const labels = { particular: "Particular", profesional: "Profesional" };

  it("con tipo", () => {
    expect(providerTipoLabel("particular", labels)).toBe("Particular");
    expect(providerTipoLabel("profesional", labels)).toBe("Profesional");
  });

  it("sin tipo → null", () => {
    expect(providerTipoLabel(null, labels)).toBeNull();
    expect(providerTipoLabel("", labels)).toBeNull();
    expect(providerTipoLabel("otro", labels)).toBeNull();
  });
});

describe("formatProviderCardName", () => {
  const short = (n, a) => [n, a?.[0] ? `${a[0]}.` : ""].filter(Boolean).join(" ");

  it("usa comercial si existe", () => {
    expect(
      formatProviderCardName(
        { nombre: "Ana", apellido: "García", nombre_comercial: "Luna" },
        short,
      ),
    ).toBe("Luna (Ana G.)");
  });
});

describe("resolveServiceTipoProveedor", () => {
  it("usa el tipo del servicio", () => {
    expect(
      resolveServiceTipoProveedor(
        { tipo_proveedor: "particular" },
        { tipo_proveedor: "profesional" },
      ),
    ).toBe("particular");
    expect(
      resolveServiceTipoProveedor(
        { tipo_proveedor: "profesional" },
        { tipo_proveedor: "particular" },
      ),
    ).toBe("profesional");
  });

  it("fallback al perfil si el servicio no tiene tipo", () => {
    expect(
      resolveServiceTipoProveedor({}, { tipo_proveedor: "profesional" }),
    ).toBe("profesional");
    expect(
      resolveServiceTipoProveedor(
        { tipo_proveedor: null },
        { tipo_proveedor: "particular" },
      ),
    ).toBe("particular");
    expect(resolveServiceTipoProveedor(null, null)).toBeNull();
  });
});

describe("resolveProveedorPublicTipo", () => {
  it("Profesional si algún servicio es profesional", () => {
    expect(
      resolveProveedorPublicTipo(
        [{ tipo_proveedor: "particular" }, { tipo_proveedor: "profesional" }],
        { tipo_proveedor: "particular" },
      ),
    ).toBe("profesional");
  });

  it("particular si todos lo son; si no hay servicios, el del perfil", () => {
    expect(
      resolveProveedorPublicTipo(
        [{ tipo_proveedor: "particular" }],
        { tipo_proveedor: "profesional" },
      ),
    ).toBe("particular");
    expect(
      resolveProveedorPublicTipo([], { tipo_proveedor: "profesional" }),
    ).toBe("profesional");
  });
});

describe("NIF pedido solo la primera vez", () => {
  it("con NIF en perfil no vuelve a pedirse para otro servicio profesional", () => {
    const perfil = {
      tipo_proveedor: "particular",
      nif_cif: "12345678Z",
    };
    expect(Boolean(normalizeNifCif(perfil.nif_cif))).toBe(true);
    expect(profileNeedsProviderDeclarations(perfil)).toBe(false);
    const servicioProfesional = resolveServiceTipoProveedor(
      { tipo_proveedor: "profesional" },
      perfil,
    );
    expect(servicioProfesional).toBe("profesional");
    const pedirNif =
      servicioProfesional === "profesional" && !normalizeNifCif(perfil.nif_cif);
    expect(pedirNif).toBe(false);
  });

  it("sin NIF sí se pide al ofrecer como profesional", () => {
    const perfil = { tipo_proveedor: "particular", nif_cif: null };
    const pedirNif =
      resolveServiceTipoProveedor({ tipo_proveedor: "profesional" }, perfil) ===
        "profesional" && !normalizeNifCif(perfil.nif_cif);
    expect(pedirNif).toBe(true);
  });
});

describe("comisión proveedor desde comisiones-vertical", () => {
  it("tasas conocidas y ejemplo 100 €", () => {
    expect(getProviderCommissionRate("alojamiento")).toBe(
      COMMISSION_BY_VERTICAL.alojamiento.provider,
    );
    expect(getProviderCommissionRate("mascotas")).toBe(
      COMMISSION_BY_VERTICAL.mascotas.provider,
    );
    expect(getProviderCommissionRate("ninos")).toBe(
      COMMISSION_BY_VERTICAL.ninos.provider,
    );
    expect(100 * getProviderPayoutFactor("alojamiento")).toBe(89);
    expect(100 * getProviderPayoutFactor("mascotas")).toBe(95);
    expect(100 * getProviderPayoutFactor("ninos")).toBe(100);
  });
});
