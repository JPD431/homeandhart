/**
 * Visibilidad de contadores/copy de "reservas sin comisión".
 * No altera el claim ni las tasas; solo decide qué mostrar.
 */

import {
  getClientCommissionRate,
  getProviderCommissionRate,
  orderWouldChargeClientCommission,
  orderWouldChargeProviderCommission,
} from "@/app/lib/comisiones-vertical";

export function getReservasSinComisionCliente(perfil) {
  return Math.max(0, Number(perfil?.reservas_sin_comision_cliente) || 0);
}

export function getReservasSinComisionProveedor(perfil) {
  return Math.max(0, Number(perfil?.reservas_sin_comision_proveedor) || 0);
}

/** Chip/contador cliente en panel cliente o navbar (modo cliente). */
export function shouldShowClienteSinComisionCounter(count) {
  return Number(count) > 0;
}

/**
 * Checkout: el cupo de cliente solo tiene efecto si alguna línea cobra comisión
 * (mascotas / niñeras). En alojamiento (0 %) no se menciona ni se cuenta.
 */
export function shouldShowClienteSinComisionInCheckout(verticals, count) {
  return (
    Number(count) > 0 && orderWouldChargeClientCommission(verticals || [])
  );
}

/**
 * Panel proveedor: solo si hay cupos y el proveedor tiene verticales con
 * comisión de proveedor > 0 (alojamiento / mascotas). Niñeras = 0 % → ocultar.
 */
export function shouldShowProveedorSinComisionCounter(count, serviceVerticals) {
  if (!(Number(count) > 0)) return false;
  return orderWouldChargeProviderCommission(serviceVerticals || []);
}

/** Copy tipo "primeras reservas sin comisión" para proveedores. */
export function providerSinComisionPromoApplies(verticals) {
  return orderWouldChargeProviderCommission(verticals || []);
}

export function clientSinComisionAppliesToVertical(vertical) {
  return getClientCommissionRate(vertical) > 0;
}

export function providerSinComisionAppliesToVertical(vertical) {
  return getProviderCommissionRate(vertical) > 0;
}
