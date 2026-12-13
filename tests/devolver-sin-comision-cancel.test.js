import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { releaseReservaSinComision } = vi.hoisted(() => ({
  releaseReservaSinComision: vi.fn(),
}));

vi.mock("@/app/lib/sin-comision-claim", () => ({
  releaseReservaSinComision: (...args) => releaseReservaSinComision(...args),
  discardSinComisionClaim: vi.fn(async () => true),
}));

vi.mock("@/app/lib/referido-cupos", () => ({
  restoreReferidoCupoOnCancel: vi.fn(async () => "not_found"),
}));

import {
  bookingUsoReservaSinComisionCliente,
  restaurarReservaSinComisionClienteCancel,
  sinComisionClienteIdempotencyKey,
} from "@/app/lib/devolver-sin-comision-cancel";

function makeSupabase({ siblings = [] } = {}) {
  const neq = vi.fn(async () => ({ data: siblings, error: null }));
  const eqCliente = vi.fn(() => ({ neq }));
  const eqGrupo = vi.fn(() => ({ eq: eqCliente }));
  const select = vi.fn(() => ({ eq: eqGrupo }));
  return {
    from: vi.fn(() => ({ select })),
    _neq: neq,
  };
}

describe("bookingUsoReservaSinComisionCliente", () => {
  it("true solo si cliente_sin_comision", () => {
    expect(
      bookingUsoReservaSinComisionCliente({ cliente_sin_comision: true }),
    ).toBe(true);
    expect(
      bookingUsoReservaSinComisionCliente({ cliente_sin_comision: false }),
    ).toBe(false);
    expect(bookingUsoReservaSinComisionCliente({})).toBe(false);
  });
});

describe("restaurarReservaSinComisionClienteCancel", () => {
  beforeEach(() => {
    releaseReservaSinComision.mockReset();
  });

  it("cancela el cliente con cupo: se devuelve", async () => {
    const supabase = makeSupabase({ siblings: [] });
    releaseReservaSinComision.mockResolvedValue(true);

    const result = await restaurarReservaSinComisionClienteCancel(
      supabase,
      {
        id: "b1",
        cliente_sin_comision: true,
        grupo_reserva: "g1",
      },
      "[test-cliente]",
    );

    expect(result.restored).toBe(true);
    expect(result.reason).toBe("restored");
    expect(releaseReservaSinComision).toHaveBeenCalledWith(
      supabase,
      sinComisionClienteIdempotencyKey("g1"),
    );
  });

  it("cancela el proveedor con cupo: se devuelve", async () => {
    const supabase = makeSupabase({ siblings: [] });
    releaseReservaSinComision.mockResolvedValue(true);

    const result = await restaurarReservaSinComisionClienteCancel(
      supabase,
      {
        id: "b2",
        cliente_sin_comision: true,
        grupo_reserva: "g-prov",
      },
      "[test-proveedor]",
    );

    expect(result.restored).toBe(true);
    expect(releaseReservaSinComision).toHaveBeenCalledTimes(1);
    expect(releaseReservaSinComision).toHaveBeenCalledWith(
      supabase,
      "sin-comision:cliente:grupo:g-prov",
    );
  });

  it("reserva que no usó cupo: no se devuelve", async () => {
    const supabase = makeSupabase();
    const result = await restaurarReservaSinComisionClienteCancel(
      supabase,
      {
        id: "b3",
        cliente_sin_comision: false,
        grupo_reserva: "g3",
      },
    );

    expect(result).toEqual({
      restored: false,
      skipped: true,
      reason: "no_uso_cupo",
    });
    expect(releaseReservaSinComision).not.toHaveBeenCalled();
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("doble llamada: se devuelve una sola vez", async () => {
    const supabase = makeSupabase({ siblings: [] });
    releaseReservaSinComision
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);

    const booking = {
      id: "b4",
      cliente_sin_comision: true,
      grupo_reserva: "g4",
    };

    const first = await restaurarReservaSinComisionClienteCancel(
      supabase,
      booking,
    );
    const second = await restaurarReservaSinComisionClienteCancel(
      supabase,
      booking,
    );

    expect(first.restored).toBe(true);
    expect(second.restored).toBe(false);
    expect(second.reason).toBe("already_released");
    expect(releaseReservaSinComision).toHaveBeenCalledTimes(2);
  });

  it("grupo con hermano activo: no libera el cupo aún", async () => {
    const supabase = makeSupabase({
      siblings: [{ id: "b-sib", estado: "confirmada" }],
    });

    const result = await restaurarReservaSinComisionClienteCancel(supabase, {
      id: "b5",
      cliente_sin_comision: true,
      grupo_reserva: "g5",
    });

    expect(result.restored).toBe(false);
    expect(result.reason).toBe("hermanos_activos");
    expect(releaseReservaSinComision).not.toHaveBeenCalled();
  });
});
