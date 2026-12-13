import { describe, expect, it } from "vitest";
import {
  clientSinComisionAppliesToVertical,
  getReservasSinComisionCliente,
  getReservasSinComisionProveedor,
  providerSinComisionAppliesToVertical,
  providerSinComisionPromoApplies,
  shouldShowClienteSinComisionCounter,
  shouldShowClienteSinComisionInCheckout,
  shouldShowProveedorSinComisionCounter,
} from "@/app/lib/sin-comision-visibility";

describe("sin-comision-visibility", () => {
  it("lee contadores del perfil (mínimo 0)", () => {
    expect(getReservasSinComisionCliente({ reservas_sin_comision_cliente: 2 })).toBe(2);
    expect(getReservasSinComisionProveedor({ reservas_sin_comision_proveedor: 3 })).toBe(3);
    expect(getReservasSinComisionCliente(null)).toBe(0);
    expect(getReservasSinComisionProveedor({ reservas_sin_comision_proveedor: -1 })).toBe(0);
  });

  it("chip cliente: solo si count > 0", () => {
    expect(shouldShowClienteSinComisionCounter(3)).toBe(true);
    expect(shouldShowClienteSinComisionCounter(0)).toBe(false);
    expect(shouldShowClienteSinComisionCounter(null)).toBe(false);
  });

  it("checkout cliente: oculto en alojamiento (0 %); visible en mascotas/niñeras con cupos", () => {
    expect(shouldShowClienteSinComisionInCheckout(["alojamiento"], 3)).toBe(false);
    expect(shouldShowClienteSinComisionInCheckout(["mascotas"], 2)).toBe(true);
    expect(shouldShowClienteSinComisionInCheckout(["ninos"], 1)).toBe(true);
    expect(shouldShowClienteSinComisionInCheckout(["mascotas", "alojamiento"], 1)).toBe(
      true,
    );
    expect(shouldShowClienteSinComisionInCheckout(["ninos"], 0)).toBe(false);
  });

  it("panel proveedor: oculto si solo niñeras o count 0; visible con alojamiento/mascotas", () => {
    expect(shouldShowProveedorSinComisionCounter(3, ["ninos"])).toBe(false);
    expect(shouldShowProveedorSinComisionCounter(0, ["alojamiento"])).toBe(false);
    expect(shouldShowProveedorSinComisionCounter(2, ["alojamiento"])).toBe(true);
    expect(shouldShowProveedorSinComisionCounter(1, ["mascotas"])).toBe(true);
    expect(shouldShowProveedorSinComisionCounter(1, ["ninos", "mascotas"])).toBe(true);
  });

  it("promo proveedor: solo si hay vertical con comisión de proveedor", () => {
    expect(providerSinComisionPromoApplies(["ninos"])).toBe(false);
    expect(providerSinComisionPromoApplies(["alojamiento"])).toBe(true);
    expect(providerSinComisionPromoApplies(["mascotas"])).toBe(true);
  });

  it("aplica por vertical según tasas reales", () => {
    expect(clientSinComisionAppliesToVertical("alojamiento")).toBe(false);
    expect(clientSinComisionAppliesToVertical("mascotas")).toBe(true);
    expect(clientSinComisionAppliesToVertical("ninos")).toBe(true);
    expect(providerSinComisionAppliesToVertical("alojamiento")).toBe(true);
    expect(providerSinComisionAppliesToVertical("mascotas")).toBe(true);
    expect(providerSinComisionAppliesToVertical("ninos")).toBe(false);
  });
});
