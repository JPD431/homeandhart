import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACCOUNT_DELETE_BLOCK_MESSAGES_EN,
  ACCOUNT_DELETE_BLOCK_MESSAGES_ES,
  accountDeleteBlockNeedsSupportLink,
  loadAccountAnonymizeBlockFlags,
  messageForAccountDeleteBlock,
  resolveAccountAnonymizeBlockReason,
} from "@/app/lib/account-anonymize-blocks";
import { getInactiveAnonymizeBlockReason } from "@/app/lib/retention-guards";

describe("messageForAccountDeleteBlock", () => {
  it.each([
    "deuda_pendiente",
    "credito_disponible",
    "reembolso_pendiente",
    "incidencia_abierta",
  ])("es: mensaje fijo para %s", (reason) => {
    expect(messageForAccountDeleteBlock(reason, "es")).toBe(
      ACCOUNT_DELETE_BLOCK_MESSAGES_ES[reason],
    );
  });

  it.each([
    "deuda_pendiente",
    "credito_disponible",
    "reembolso_pendiente",
    "incidencia_abierta",
  ])("en: mensaje fijo para %s", (reason) => {
    expect(messageForAccountDeleteBlock(reason, "en")).toBe(
      ACCOUNT_DELETE_BLOCK_MESSAGES_EN[reason],
    );
  });

  it("soporte link solo para deuda/crédito (y saldo/admin)", () => {
    expect(accountDeleteBlockNeedsSupportLink("deuda_pendiente")).toBe(true);
    expect(accountDeleteBlockNeedsSupportLink("credito_disponible")).toBe(true);
    expect(accountDeleteBlockNeedsSupportLink("reembolso_pendiente")).toBe(
      false,
    );
    expect(accountDeleteBlockNeedsSupportLink("incidencia_abierta")).toBe(
      false,
    );
  });
});

describe("loadAccountAnonymizeBlockFlags + resolve", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function chainResult(data) {
    const thenable = {
      eq: vi.fn(() => thenable),
      in: vi.fn(() => thenable),
      limit: vi.fn(() => thenable),
      maybeSingle: vi.fn(async () => ({ data, error: null })),
      then: undefined,
    };
    // Terminal await on query builder → { data, error }
    thenable.then = (resolve) =>
      Promise.resolve({ data: Array.isArray(data) ? data : data ? [data] : [], error: null }).then(
        resolve,
      );
    return thenable;
  }

  it("deuda_pendiente", async () => {
    const admin = {
      from: vi.fn((table) => {
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({
                  data: {
                    deuda_pendiente: 25,
                    saldo_pendiente_transferir: 0,
                    credito_disponible: 0,
                  },
                  error: null,
                })),
              })),
            })),
          };
        }
        return {
          select: vi.fn(() => chainResult([])),
        };
      }),
    };

    const flags = await loadAccountAnonymizeBlockFlags(admin, "u1", "a@b.com");
    expect(getInactiveAnonymizeBlockReason(flags)).toBe("deuda_pendiente");
    expect(await resolveAccountAnonymizeBlockReason(admin, "u1", "a@b.com")).toBe(
      "deuda_pendiente",
    );
  });

  it("credito_disponible", async () => {
    const admin = {
      from: vi.fn((table) => {
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({
                  data: {
                    deuda_pendiente: 0,
                    saldo_pendiente_transferir: 0,
                    credito_disponible: 12.5,
                  },
                  error: null,
                })),
              })),
            })),
          };
        }
        return { select: vi.fn(() => chainResult([])) };
      }),
    };
    expect(await resolveAccountAnonymizeBlockReason(admin, "u1")).toBe(
      "credito_disponible",
    );
  });

  it("reembolso_pendiente (cliente)", async () => {
    let bookingCalls = 0;
    const admin = {
      from: vi.fn((table) => {
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({
                  data: {
                    deuda_pendiente: 0,
                    saldo_pendiente_transferir: 0,
                    credito_disponible: 0,
                  },
                  error: null,
                })),
              })),
            })),
          };
        }
        bookingCalls += 1;
        // First bookings query: refund as cliente → hit
        if (bookingCalls === 1) {
          return { select: vi.fn(() => chainResult([{ id: "b1" }])) };
        }
        return { select: vi.fn(() => chainResult([])) };
      }),
    };
    expect(await resolveAccountAnonymizeBlockReason(admin, "u1")).toBe(
      "reembolso_pendiente",
    );
  });

  it("incidencia_abierta (cliente)", async () => {
    let bookingCalls = 0;
    const admin = {
      from: vi.fn((table) => {
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({
                  data: {
                    deuda_pendiente: 0,
                    saldo_pendiente_transferir: 0,
                    credito_disponible: 0,
                  },
                  error: null,
                })),
              })),
            })),
          };
        }
        bookingCalls += 1;
        // 1 refund cliente empty, 2 refund prov empty, 3 incidencia cliente hit
        if (bookingCalls === 3) {
          return { select: vi.fn(() => chainResult([{ id: "inc1" }])) };
        }
        return { select: vi.fn(() => chainResult([])) };
      }),
    };
    expect(await resolveAccountAnonymizeBlockReason(admin, "u1")).toBe(
      "incidencia_abierta",
    );
  });

  it("sin bloqueo → null", async () => {
    const admin = {
      from: vi.fn((table) => {
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({
                  data: {
                    deuda_pendiente: 0,
                    saldo_pendiente_transferir: 0,
                    credito_disponible: 0,
                  },
                  error: null,
                })),
              })),
            })),
          };
        }
        return { select: vi.fn(() => chainResult([])) };
      }),
    };
    expect(await resolveAccountAnonymizeBlockReason(admin, "u1")).toBeNull();
  });
});
