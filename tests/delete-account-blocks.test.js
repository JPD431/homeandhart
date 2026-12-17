import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

vi.mock("@/app/lib/send-platform-email", () => ({
  sendPlatformEmail: vi.fn(async () => ({ ok: true, status: 200 })),
}));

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
import {
  accountDeleteHasLoss,
  shouldRequireConfirmLoss,
} from "@/app/lib/account-anonymize-blocks";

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
    "saldo_pendiente_transferir",
    "reembolso_pendiente",
    "incidencia_abierta",
  ])("bloquea por %s antes de storage", async (reason) => {
    resolveAccountAnonymizeBlockReason.mockResolvedValue(reason);
    const admin = makeAdmin();

    const result = await executeAccountAnonymizationAndBan(admin, "u1", {
      email: "u@test.com",
      ignoreCredito: true,
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe("account_blocked");
    expect(result.reason).toBe(reason);
    expect(result.error).toBe(ACCOUNT_DELETE_BLOCK_MESSAGES_ES[reason]);
    expect(deleteUserSensitiveStorage).not.toHaveBeenCalled();
    expect(admin.rpc).not.toHaveBeenCalled();
    expect(resolveAccountAnonymizeBlockReason).toHaveBeenCalledWith(
      admin,
      "u1",
      "u@test.com",
      { ignoreCredito: true },
    );
  });

  it("con ignoreCredito no trata credito_disponible como bloqueo duro (resolve null)", async () => {
    resolveAccountAnonymizeBlockReason.mockResolvedValue(null);
    const admin = makeAdmin();

    const result = await executeAccountAnonymizationAndBan(admin, "u1", {
      email: "u@test.com",
      ignoreCredito: true,
    });

    expect(result.ok).toBe(true);
    expect(resolveAccountAnonymizeBlockReason).toHaveBeenCalledWith(
      admin,
      "u1",
      "u@test.com",
      { ignoreCredito: true },
    );
    expect(deleteUserSensitiveStorage).toHaveBeenCalled();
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

describe("executeAccountAnonymizationAndBan resuelve account_deletion_requests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    countActiveBookingsBlockingDelete.mockResolvedValue(0);
    resolveAccountAnonymizeBlockReason.mockResolvedValue(null);
  });

  function makeAdminWithDeletionRequests({ updateResult } = {}) {
    const updateIn = vi.fn(() => ({
      select: vi.fn(async () => updateResult ?? { data: [], error: null }),
    }));
    const updateEq = vi.fn(() => ({
      in: updateIn,
    }));
    const update = vi.fn(() => ({
      eq: updateEq,
    }));

    const from = vi.fn((table) => {
      if (table === "account_deletion_requests") {
        return { update };
      }
      if (table === "bookings") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(async () => ({ data: [], error: null })),
          })),
        };
      }
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({
              data: { nombre: "Ana", foto_perfil: null },
              error: null,
            })),
          })),
        })),
      };
    });

    return {
      from,
      update,
      updateEq,
      updateIn,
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

  it("cierre con solicitud abierta → queda resuelta", async () => {
    const admin = makeAdminWithDeletionRequests({
      updateResult: { data: [{ id: "req-1" }], error: null },
    });

    const result = await executeAccountAnonymizationAndBan(admin, "u1", {
      skipFinancialBlocks: true,
    });

    expect(result.ok).toBe(true);
    expect(admin.from).toHaveBeenCalledWith("account_deletion_requests");
    expect(admin.update).toHaveBeenCalledWith(
      expect.objectContaining({
        estado: "resuelta",
        resolved_at: expect.any(String),
      }),
    );
    expect(admin.updateEq).toHaveBeenCalledWith("user_id", "u1");
    expect(admin.updateIn).toHaveBeenCalledWith("estado", [
      "abierta",
      "lista_para_revisar",
    ]);
  });

  it("cierre sin solicitud → sin error", async () => {
    const admin = makeAdminWithDeletionRequests({
      updateResult: { data: [], error: null },
    });

    const result = await executeAccountAnonymizationAndBan(admin, "u1", {
      skipFinancialBlocks: true,
    });

    expect(result.ok).toBe(true);
    expect(admin.update).toHaveBeenCalled();
  });

  it("error al actualizar → el cierre sigue siendo correcto", async () => {
    const admin = makeAdminWithDeletionRequests({
      updateResult: {
        data: null,
        error: {
          code: "42P01",
          message: 'relation "account_deletion_requests" does not exist',
        },
      },
    });

    const result = await executeAccountAnonymizationAndBan(admin, "u1", {
      skipFinancialBlocks: true,
    });

    expect(result.ok).toBe(true);
    expect(result.anonymized).toBe(true);
    expect(admin.rpc).toHaveBeenCalled();
  });

  it("no marca resuelta si el cierre falla antes", async () => {
    resolveAccountAnonymizeBlockReason.mockResolvedValue("deuda_pendiente");
    const admin = makeAdminWithDeletionRequests();

    const result = await executeAccountAnonymizationAndBan(admin, "u1", {
      email: "u@test.com",
    });

    expect(result.ok).toBe(false);
    expect(admin.update).not.toHaveBeenCalled();
  });
});

describe("confirm_loss_required helpers", () => {
  it("sin pérdida no exige confirm_loss", () => {
    const loss = { credito: 0, cupos: 0, reservas_sin_comision: 0 };
    expect(accountDeleteHasLoss(loss)).toBe(false);
    expect(shouldRequireConfirmLoss(loss, { confirm: true })).toBe(false);
  });

  it("con crédito exige confirm_loss y con confirm_loss:true no", () => {
    const loss = { credito: 12.5, cupos: 0, reservas_sin_comision: 0 };
    expect(accountDeleteHasLoss(loss)).toBe(true);
    expect(shouldRequireConfirmLoss(loss, { confirm: true })).toBe(true);
    expect(
      shouldRequireConfirmLoss(loss, { confirm: true, confirm_loss: true }),
    ).toBe(false);
  });

  it("con solo premios/cupos exige confirm_loss", () => {
    expect(
      shouldRequireConfirmLoss(
        { credito: 0, cupos: 2, reservas_sin_comision: 0 },
        {},
      ),
    ).toBe(true);
    expect(
      shouldRequireConfirmLoss(
        { credito: 0, cupos: 0, reservas_sin_comision: 1 },
        { confirm_loss: false },
      ),
    ).toBe(true);
    expect(
      shouldRequireConfirmLoss(
        { credito: 0, cupos: 1, reservas_sin_comision: 1 },
        { confirm_loss: true },
      ),
    ).toBe(false);
  });
});
