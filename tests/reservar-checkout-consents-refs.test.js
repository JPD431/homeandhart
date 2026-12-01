import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  EMPTY_CHECKOUT_CONSENTS,
  checkoutConsentsReady,
} from "@/app/lib/checkout-consents";
import {
  applyBundleStateToReservarSetters,
  buildBundleStateSnapshot,
} from "@/app/lib/bundle-persist";

const RESERVAR_PAGE = join(
  process.cwd(),
  "app/[lang]/reservar/[serviceId]/page.js",
);

describe("reservar checkout consents refs", () => {
  it("no referencia setAceptaPolitica / aceptaPolitica en la página", () => {
    const src = readFileSync(RESERVAR_PAGE, "utf8");
    expect(src).not.toMatch(/\bsetAceptaPolitica\b/);
    expect(src).not.toMatch(/\baceptaPolitica\b/);
    expect(src).not.toMatch(/\baceptaBundle\b/);
    expect(src).toMatch(/\bEMPTY_CHECKOUT_CONSENTS\b/);
    expect(src).toMatch(/\bsetCheckoutConsents\b/);
  });

  it("EMPTY_CHECKOUT_CONSENTS deja checkoutReady en false", () => {
    expect(checkoutConsentsReady(EMPTY_CHECKOUT_CONSENTS, false)).toBe(false);
    expect(checkoutConsentsReady(EMPTY_CHECKOUT_CONSENTS, true)).toBe(false);
  });

  it("restore de snapshot antiguo aceptaPolitica mapea a checkoutConsents", () => {
    let consents = null;
    applyBundleStateToReservarSetters(
      {
        fechaInicio: "2026-06-10",
        aceptaPolitica: true,
      },
      {
        setFechaInicio: () => {},
        setFechaFin: () => {},
        setHora: () => {},
        setDuracionHoras: () => {},
        setModalidadCobro: () => {},
        setNumHuespedes: () => {},
        setMensaje: () => {},
        setCheckoutConsents: (v) => {
          consents = v;
        },
        setBundleServices: () => {},
        setCartByServiceId: () => {},
        setMainServiceId: () => {},
      },
    );
    expect(consents).toEqual({
      revisionPrecioPago: true,
      intermediacionInmediata: true,
      desistimientoInicioAnticipado: false,
    });
  });

  it("snapshot persiste checkoutConsents y no depende de setAceptaPolitica", () => {
    const snap = buildBundleStateSnapshot({
      origenServiceId: "svc-1",
      mainServiceId: "svc-1",
      bundleServices: [],
      cartByServiceId: {},
      checkoutConsents: {
        revisionPrecioPago: true,
        intermediacionInmediata: true,
        desistimientoInicioAnticipado: false,
      },
    });
    expect(snap.checkoutConsents.revisionPrecioPago).toBe(true);
    expect(snap.aceptaPolitica).toBe(true);
  });
});
