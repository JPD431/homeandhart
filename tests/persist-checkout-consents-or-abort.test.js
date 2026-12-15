import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

vi.mock("@/app/lib/checkout-consents", () => ({
  recordCheckoutConsentsForBookings: vi.fn(),
}));

import { recordCheckoutConsentsForBookings } from "@/app/lib/checkout-consents";
import { persistCheckoutConsentsOrAbort } from "@/app/lib/persist-checkout-consents-or-abort";

describe("persistCheckoutConsentsOrAbort", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function makeAdmin() {
    const deleteIn = vi.fn(async () => ({ error: null }));
    return {
      from: vi.fn((table) => {
        expect(table).toBe("disponibilidad");
        return {
          delete: vi.fn(() => ({
            in: deleteIn,
          })),
        };
      }),
      _deleteIn: deleteIn,
    };
  }

  const consents = {
    revision_precio_pago: true,
    intermediacion_inmediata: true,
    desistimiento_inicio_anticipado: false,
  };

  it("éxito: no hace rollback y no cancela cobro", async () => {
    recordCheckoutConsentsForBookings.mockResolvedValue({
      ok: true,
      rowsInserted: 2,
    });
    const admin = makeAdmin();
    const rollbackInsertedBookings = vi.fn();
    const releaseCreditoDebito = vi.fn();
    const releaseReservaSinComision = vi.fn();

    const result = await persistCheckoutConsentsOrAbort(
      admin,
      {
        userId: "u1",
        checkoutConsentPersist: {
          consents,
          requireWithdrawal: false,
          ipAddress: "1.2.3.4",
        },
        insertedBookings: [{ id: "b1" }],
        insertedBookingIds: ["b1"],
        paymentIntentIdsForRollback: ["pi_1"],
        creditoIdempotencyKey: "cred_1",
        sinComisionIdempotencyKey: "sc_1",
      },
      {
        rollbackInsertedBookings,
        releaseCreditoDebito,
        releaseReservaSinComision,
      },
    );

    expect(result.ok).toBe(true);
    expect(rollbackInsertedBookings).not.toHaveBeenCalled();
    expect(releaseCreditoDebito).not.toHaveBeenCalled();
    expect(releaseReservaSinComision).not.toHaveBeenCalled();
    expect(admin._deleteIn).not.toHaveBeenCalled();
  });

  it("fallo de guardado: rollback bookings + cancela PIs + libera crédito", async () => {
    recordCheckoutConsentsForBookings.mockResolvedValue({
      ok: false,
      error: "insert failed",
    });
    const admin = makeAdmin();
    const rollbackInsertedBookings = vi.fn(async () => {});
    const releaseCreditoDebito = vi.fn(async () => {});
    const releaseReservaSinComision = vi.fn(async () => {});

    const result = await persistCheckoutConsentsOrAbort(
      admin,
      {
        userId: "u1",
        checkoutConsentPersist: {
          consents,
          requireWithdrawal: false,
          ipAddress: "1.2.3.4",
        },
        insertedBookings: [{ id: "b1" }, { id: "b2" }],
        insertedBookingIds: ["b1", "b2"],
        paymentIntentIdsForRollback: ["pi_1"],
        creditoIdempotencyKey: "cred_1",
        sinComisionIdempotencyKey: "sc_1",
        grupoReserva: "g1",
      },
      {
        rollbackInsertedBookings,
        releaseCreditoDebito,
        releaseReservaSinComision,
      },
    );

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/prueba de aceptación/);
    expect(admin._deleteIn).toHaveBeenCalledWith("booking_id", ["b1", "b2"]);
    expect(rollbackInsertedBookings).toHaveBeenCalledWith(["b1", "b2"], ["pi_1"]);
    expect(releaseCreditoDebito).toHaveBeenCalledWith(admin, "cred_1");
    expect(releaseReservaSinComision).toHaveBeenCalledWith(admin, "sc_1");
  });
});
