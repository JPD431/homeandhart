import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

vi.mock("@/app/lib/delete-account-storage", () => ({
  deleteUserSensitiveStorage: vi.fn(async () => {}),
}));

vi.mock("@/app/lib/delete-account-active-bookings", () => ({
  countActiveBookingsBlockingDelete: vi.fn(async () => 0),
}));

vi.mock("@/app/lib/account-anonymize-blocks", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    resolveAccountAnonymizeBlockReason: vi.fn(),
  };
});

import { countActiveBookingsBlockingDelete } from "@/app/lib/delete-account-active-bookings";
import { resolveAccountAnonymizeBlockReason } from "@/app/lib/account-anonymize-blocks";
import { ACCOUNT_DELETE_BLOCK_MESSAGES_ES } from "@/app/lib/account-anonymize-blocks";
import { executeAccountAnonymizationAndBan } from "@/app/lib/delete-account-execute";
import { deleteUserSensitiveStorage } from "@/app/lib/delete-account-storage";

describe("executeAccountAnonymizationAndBan bloqueos financieros", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    countActiveBookingsBlockingDelete.mockResolvedValue(0);
  });

  function makeAdmin() {
    return {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({
              data: { nombre: "Ana", foto_perfil: null },
              error: null,
            })),
          })),
        })),
      })),
      rpc: vi.fn(async () => ({ data: { ok: true }, error: null })),
      auth: {
        admin: {
          getUserById: vi.fn(async () => ({ data: { user: {} } })),
          updateUserById: vi.fn(async () => ({ error: null })),
          signOut: vi.fn(async () => ({ error: null })),
        },
      },
    };
  }

  it.each([
    "deuda_pendiente",
    "credito_disponible",
    "reembolso_pendiente",
    "incidencia_abierta",
  ])("bloquea por %s antes de storage", async (reason) => {
    resolveAccountAnonymizeBlockReason.mockResolvedValue(reason);
    const admin = makeAdmin();

    const result = await executeAccountAnonymizationAndBan(admin, "u1", {
      email: "u@test.com",
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe("account_blocked");
    expect(result.reason).toBe(reason);
    expect(result.error).toBe(ACCOUNT_DELETE_BLOCK_MESSAGES_ES[reason]);
    expect(deleteUserSensitiveStorage).not.toHaveBeenCalled();
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  it("sin bloqueo continúa (llama storage)", async () => {
    resolveAccountAnonymizeBlockReason.mockResolvedValue(null);
    const admin = makeAdmin();

    const result = await executeAccountAnonymizationAndBan(admin, "u1", {
      email: "u@test.com",
    });

    expect(result.ok).toBe(true);
    expect(deleteUserSensitiveStorage).toHaveBeenCalled();
    expect(admin.rpc).toHaveBeenCalled();
  });
});
