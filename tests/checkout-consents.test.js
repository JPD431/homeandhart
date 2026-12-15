import { describe, expect, it } from "vitest";
import { LEGAL_DOCS_VERSION } from "@/app/lib/legal-versions";
import {
  buildCheckoutConsentRows,
  checkoutConsentsPayload,
  checkoutConsentsReady,
  needsWithdrawalConsent,
  resolveCheckoutWithdrawalRequired,
  servicesNeedWithdrawalConsent,
  servicesNeedMascotasDeclarations,
  validateCheckoutConsents,
} from "@/app/lib/checkout-consents";

describe("needsWithdrawalConsent", () => {
  const now = new Date("2026-06-01T12:00:00");

  it("no aplica a alojamiento ni particular", () => {
    expect(
      needsWithdrawalConsent({
        vertical: "alojamiento",
        tipoProveedor: "profesional",
        fechaInicio: "2026-06-05",
        now,
      }),
    ).toBe(false);
    expect(
      needsWithdrawalConsent({
        vertical: "ninos",
        tipoProveedor: "particular",
        fechaInicio: "2026-06-05",
        hora: "10:00",
        now,
      }),
    ).toBe(false);
  });

  it("aplica a cuidado profesional con inicio < 14 días", () => {
    expect(
      needsWithdrawalConsent({
        vertical: "ninos",
        tipoProveedor: "profesional",
        fechaInicio: "2026-06-05",
        hora: "10:00",
        now,
      }),
    ).toBe(true);
    expect(
      needsWithdrawalConsent({
        vertical: "mascotas",
        tipoProveedor: "profesional",
        fechaInicio: "2026-06-10",
        now,
      }),
    ).toBe(true);
  });

  it("no aplica si faltan ≥ 14 días", () => {
    expect(
      needsWithdrawalConsent({
        vertical: "ninos",
        tipoProveedor: "profesional",
        fechaInicio: "2026-06-20",
        hora: "10:00",
        now,
      }),
    ).toBe(false);
  });
});

describe("servicesNeedWithdrawalConsent", () => {
  const now = new Date("2026-06-01T12:00:00");

  it("bundle: true si alguno lo requiere", () => {
    expect(
      servicesNeedWithdrawalConsent(
        [
          {
            vertical: "alojamiento",
            tipo_proveedor: "profesional",
            fecha_inicio: "2026-06-05",
          },
          {
            vertical: "ninos",
            tipo_proveedor: "profesional",
            fecha_inicio: "2026-06-05",
            hora: "09:00",
          },
        ],
        now,
      ),
    ).toBe(true);
  });

  it("usa el tipo del servicio, no el del perfil implícito", () => {
    expect(
      servicesNeedWithdrawalConsent(
        [
          {
            vertical: "ninos",
            tipo_proveedor: "particular",
            fecha_inicio: "2026-06-05",
            hora: "10:00",
          },
        ],
        now,
      ),
    ).toBe(false);
    expect(
      servicesNeedWithdrawalConsent(
        [
          {
            vertical: "ninos",
            tipo_proveedor: "profesional",
            fecha_inicio: "2026-06-05",
            hora: "10:00",
          },
        ],
        now,
      ),
    ).toBe(true);
  });
});

describe("resolveCheckoutWithdrawalRequired", () => {
  const nowContexts = [
    {
      service_id: "svc-1",
      fecha_inicio: "2026-06-05",
      hora: "10:00",
    },
  ];

  function mockAdmin({ services, profiles = [] }) {
    return {
      from(table) {
        const rows =
          table === "services" ? services : table === "profiles" ? profiles : [];
        return {
          select() {
            return {
              in(_col, ids) {
                return Promise.resolve({
                  data: rows.filter((r) => ids.includes(r.id)),
                  error: null,
                });
              },
            };
          },
        };
      },
    };
  }

  it("desistimiento según tipo del servicio (ignora perfil si el servicio lo tiene)", async () => {
    const particularSvc = await resolveCheckoutWithdrawalRequired(
      mockAdmin({
        services: [
          {
            id: "svc-1",
            vertical: "ninos",
            proveedor_id: "p1",
            tipo_proveedor: "particular",
          },
        ],
        profiles: [{ id: "p1", tipo_proveedor: "profesional" }],
      }),
      nowContexts,
    );
    expect(particularSvc.ok).toBe(true);
    expect(particularSvc.requireWithdrawal).toBe(false);

    const profesionalSvc = await resolveCheckoutWithdrawalRequired(
      mockAdmin({
        services: [
          {
            id: "svc-1",
            vertical: "ninos",
            proveedor_id: "p1",
            tipo_proveedor: "profesional",
          },
        ],
        profiles: [{ id: "p1", tipo_proveedor: "particular" }],
      }),
      nowContexts,
    );
    expect(profesionalSvc.ok).toBe(true);
    expect(profesionalSvc.requireWithdrawal).toBe(true);
  });

  it("fallback al perfil si el servicio no tiene tipo", async () => {
    const r = await resolveCheckoutWithdrawalRequired(
      mockAdmin({
        services: [
          {
            id: "svc-1",
            vertical: "ninos",
            proveedor_id: "p1",
            tipo_proveedor: null,
          },
        ],
        profiles: [{ id: "p1", tipo_proveedor: "profesional" }],
      }),
      nowContexts,
    );
    expect(r.ok).toBe(true);
    expect(r.requireWithdrawal).toBe(true);
  });
});

describe("validateCheckoutConsents", () => {
  it("exige las dos casillas base", () => {
    const r = validateCheckoutConsents({});
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual([
      "revision_precio_pago",
      "intermediacion_inmediata",
    ]);
  });

  it("exige desistimiento solo cuando aplica", () => {
    const base = {
      revision_precio_pago: true,
      intermediacion_inmediata: true,
    };
    expect(validateCheckoutConsents(base).ok).toBe(true);
    expect(
      validateCheckoutConsents(base, { requireWithdrawal: true }).missing,
    ).toEqual(["desistimiento_inicio_anticipado"]);
    expect(
      validateCheckoutConsents(
        { ...base, desistimiento_inicio_anticipado: true },
        { requireWithdrawal: true },
      ).ok,
    ).toBe(true);
  });

  it("exige casillas de mascotas solo cuando aplica", () => {
    const base = {
      revision_precio_pago: true,
      intermediacion_inmediata: true,
    };
    expect(validateCheckoutConsents(base).ok).toBe(true);
    expect(
      validateCheckoutConsents(base, { requireMascotas: true }).missing,
    ).toEqual(["mascota_microchip_vacunas", "mascota_no_peligroso"]);
    expect(
      validateCheckoutConsents(
        {
          ...base,
          mascota_microchip_vacunas: true,
          mascota_no_peligroso: false,
        },
        { requireMascotas: true },
      ).missing,
    ).toEqual(["mascota_no_peligroso"]);
    expect(
      validateCheckoutConsents(
        {
          ...base,
          mascota_microchip_vacunas: true,
          mascota_no_peligroso: true,
        },
        { requireMascotas: true },
      ).ok,
    ).toBe(true);
  });
});

describe("servicesNeedMascotasDeclarations", () => {
  it("true solo si hay vertical mascotas", () => {
    expect(
      servicesNeedMascotasDeclarations([
        { vertical: "alojamiento" },
        { vertical: "ninos" },
      ]),
    ).toBe(false);
    expect(
      servicesNeedMascotasDeclarations([
        { vertical: "alojamiento" },
        { vertical: "mascotas" },
      ]),
    ).toBe(true);
  });
});

describe("buildCheckoutConsentRows", () => {
  it("genera filas con versión, IP y source api", () => {
    const rows = buildCheckoutConsentRows(
      "user-1",
      {
        revision_precio_pago: true,
        intermediacion_inmediata: true,
        desistimiento_inicio_anticipado: true,
      },
      {
        requireWithdrawal: true,
        ipAddress: "1.2.3.4",
        acceptedAt: "2026-06-01T00:00:00.000Z",
      },
    );
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.document_type)).toEqual([
      "revision_precio_pago",
      "intermediacion_inmediata",
      "desistimiento_inicio_anticipado",
    ]);
    expect(rows.every((r) => r.source === "api")).toBe(true);
    expect(rows.every((r) => r.document_version === LEGAL_DOCS_VERSION)).toBe(
      true,
    );
    expect(rows.every((r) => r.ip_address === "1.2.3.4")).toBe(true);
    expect(rows.every((r) => r.booking_id === undefined)).toBe(true);
  });

  it("repite aceptaciones por cada booking_id (bundle)", () => {
    const rows = buildCheckoutConsentRows(
      "user-1",
      {
        revision_precio_pago: true,
        intermediacion_inmediata: true,
        desistimiento_inicio_anticipado: false,
      },
      {
        requireWithdrawal: false,
        bookingIds: ["b1", "b2"],
        acceptedAt: "2026-06-01T00:00:00.000Z",
      },
    );
    expect(rows).toHaveLength(4);
    expect(rows.filter((r) => r.booking_id === "b1")).toHaveLength(2);
    expect(rows.filter((r) => r.booking_id === "b2")).toHaveLength(2);
    expect(
      rows.map((r) => r.document_type).sort(),
    ).toEqual([
      "intermediacion_inmediata",
      "intermediacion_inmediata",
      "revision_precio_pago",
      "revision_precio_pago",
    ]);
  });
});

describe("checkoutConsentsReady / payload", () => {
  it("ready respeta desistimiento visible", () => {
    const state = {
      revisionPrecioPago: true,
      intermediacionInmediata: true,
      desistimientoInicioAnticipado: false,
    };
    expect(checkoutConsentsReady(state, false)).toBe(true);
    expect(checkoutConsentsReady(state, true)).toBe(false);
    expect(checkoutConsentsPayload(state).revision_precio_pago).toBe(true);
  });

  it("ready exige casillas de mascotas cuando apply", () => {
    const state = {
      revisionPrecioPago: true,
      intermediacionInmediata: true,
      mascotaMicrochipVacunas: false,
      mascotaNoPeligroso: false,
    };
    expect(
      checkoutConsentsReady(state, {
        requireWithdrawal: false,
        requireMascotas: true,
      }),
    ).toBe(false);
    expect(
      checkoutConsentsReady(
        {
          ...state,
          mascotaMicrochipVacunas: true,
          mascotaNoPeligroso: true,
        },
        { requireMascotas: true },
      ),
    ).toBe(true);
    expect(checkoutConsentsPayload(state).mascota_microchip_vacunas).toBe(
      false,
    );
  });
});
