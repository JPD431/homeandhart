import { describe, expect, it } from "vitest";
import {
  clientePerfilCompleto,
  needsProviderOnboarding,
  resolvePostAuthRedirect,
} from "@/app/lib/onboarding";

describe("clientePerfilCompleto", () => {
  it("true con necesidades o ciudad", () => {
    expect(clientePerfilCompleto({ necesidades: ["ninera"] })).toBe(true);
    expect(clientePerfilCompleto({ ciudad: "Madrid" })).toBe(true);
  });

  it("false sin datos de cliente", () => {
    expect(clientePerfilCompleto({})).toBe(false);
    expect(clientePerfilCompleto(null)).toBe(false);
  });
});

describe("needsProviderOnboarding", () => {
  it("solo proveedores sin onboarding_completed_at", () => {
    expect(
      needsProviderOnboarding({
        role: "proveedor",
        onboarding_completed_at: null,
      }),
    ).toBe(true);
    expect(
      needsProviderOnboarding({
        role: "proveedor",
        onboarding_completed_at: "2026-01-01",
      }),
    ).toBe(false);
    expect(needsProviderOnboarding({ role: "cliente" })).toBe(false);
  });
});

describe("resolvePostAuthRedirect", () => {
  it("proveedor sin onboarding → /ser-proveedor (no /completar-perfil)", () => {
    expect(
      resolvePostAuthRedirect({
        role: "proveedor",
        onboarding_completed_at: null,
      }),
    ).toBe("/ser-proveedor");
  });

  it("proveedor sin onboarding pero con perfil cliente completo → /buscar", () => {
    expect(
      resolvePostAuthRedirect({
        role: "proveedor",
        onboarding_completed_at: null,
        ciudad: "Madrid",
      }),
    ).toBe("/buscar");
    expect(
      resolvePostAuthRedirect({
        role: "proveedor",
        onboarding_completed_at: null,
        necesidades: ["alojamiento"],
      }),
    ).toBe("/buscar");
  });

  it("proveedor con onboarding completo respeta modo", () => {
    expect(
      resolvePostAuthRedirect({
        role: "proveedor",
        onboarding_completed_at: "2026-01-01",
      }),
    ).toBe("/dashboard?tab=proveedor");
    expect(
      resolvePostAuthRedirect(
        {
          role: "proveedor",
          onboarding_completed_at: "2026-01-01",
        },
        "cliente",
      ),
    ).toBe("/buscar");
  });

  it("cliente sigue yendo a /completar-perfil o /buscar", () => {
    expect(resolvePostAuthRedirect({ role: "cliente" })).toBe(
      "/completar-perfil",
    );
    expect(
      resolvePostAuthRedirect({
        role: "cliente",
        ciudad: "Valencia",
      }),
    ).toBe("/buscar");
  });
});
