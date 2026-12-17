import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/lib/send-platform-email", () => ({
  sendPlatformEmail: vi.fn(async () => ({ ok: true, status: 200 })),
}));

vi.mock("@/app/lib/account-anonymize-blocks", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    resolveAccountAnonymizeBlockReason: vi.fn(async () => null),
  };
});

vi.mock("@/app/lib/delete-account-active-bookings", () => ({
  countActiveBookingsBlockingDelete: vi.fn(async () => 0),
}));

import { sendPlatformEmail } from "@/app/lib/send-platform-email";
import { resolveAccountAnonymizeBlockReason } from "@/app/lib/account-anonymize-blocks";
import { countActiveBookingsBlockingDelete } from "@/app/lib/delete-account-active-bookings";
import {
  isAccountDeletionStillBlocked,
  markReadyAccountDeletionRequests,
  messageForRegisteredDeletionRequest,
  normalizeDeletionBlockReason,
  notifyOverdueAccountDeletionRequests,
  registerAccountDeletionRequest,
  shouldWarnAccountDeletionDeadline,
} from "@/app/lib/account-deletion-requests";
import { runAccountDeletionRequestsCron } from "@/app/lib/cron/account-deletion-requests";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { translations } from "@/app/lib/i18n";

describe("account-deletion-requests helpers", () => {
  it("mensaje registrado es/en menciona un mes", () => {
    expect(messageForRegisteredDeletionRequest("es")).toMatch(/un mes/);
    expect(messageForRegisteredDeletionRequest("en")).toMatch(/one month/i);
    expect(translations.es.editarPerfil.eliminarSolicitudRegistrada).toMatch(
      /un mes/,
    );
    expect(translations.en.editarPerfil.eliminarSolicitudRegistrada).toMatch(
      /one month/i,
    );
  });

  it("normalizeDeletionBlockReason", () => {
    expect(normalizeDeletionBlockReason("active_bookings")).toBe(
      "active_bookings",
    );
    expect(normalizeDeletionBlockReason("")).toBe("unknown");
  });

  it("migración define tabla y RLS", () => {
    const sql = readFileSync(
      join(
        process.cwd(),
        "supabase/migrations/20261217120000_account_deletion_requests.sql",
      ),
      "utf8",
    );
    expect(sql).toMatch(/account_deletion_requests/);
    expect(sql).toMatch(/ON DELETE SET NULL/);
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/lista_para_revisar/);
  });

  it("aviso de pérdida ya menciona crédito, premios, descuentos y sin comisión", () => {
    const esCredito = translations.es.editarPerfil.eliminarPerdidaCredito(5);
    expect(esCredito).toMatch(/crédito/i);
    expect(esCredito).toMatch(/premios/i);
    expect(esCredito).toMatch(/descuentos/i);
    expect(esCredito).toMatch(/sin comisión/i);
    expect(translations.es.editarPerfil.eliminarPerdidaPremios).toMatch(
      /premios.*descuentos.*sin comisión/i,
    );
    const enCredito = translations.en.editarPerfil.eliminarPerdidaCredito(5);
    expect(enCredito).toMatch(/credit/i);
    expect(enCredito).toMatch(/rewards/i);
    expect(enCredito).toMatch(/discounts/i);
    expect(enCredito).toMatch(/commission-free/i);
  });
});

describe("registerAccountDeletionRequest", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sendPlatformEmail.mockResolvedValue({ ok: true, status: 200 });
  });

  function makeAdmin({ existing = null, inserted = { id: "req-1" } } = {}) {
    const insert = vi.fn(() => ({
      select: vi.fn(() => ({
        single: vi.fn(async () => ({ data: inserted, error: null })),
      })),
    }));

    const maybeSingle = vi.fn(async () => ({
      data: existing,
      error: null,
    }));

    return {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            in: vi.fn(() => ({
              order: vi.fn(() => ({
                limit: vi.fn(() => ({
                  maybeSingle,
                })),
              })),
            })),
          })),
        })),
        insert,
      })),
      _insert: insert,
      _maybeSingle: maybeSingle,
    };
  }

  it("no duplica si ya hay solicitud abierta", async () => {
    const admin = makeAdmin({ existing: { id: "req-existing" } });
    const result = await registerAccountDeletionRequest(admin, {
      userId: "u1",
      blockReason: "active_bookings",
    });
    expect(result).toEqual({ created: false, id: "req-existing" });
    expect(admin._insert).not.toHaveBeenCalled();
    expect(sendPlatformEmail).not.toHaveBeenCalled();
  });

  it("crea y avisa a ADMIN_EMAIL", async () => {
    const admin = makeAdmin({ existing: null });
    const result = await registerAccountDeletionRequest(admin, {
      userId: "u1",
      blockReason: "incidencia_abierta",
      email: "u@test.com",
    });
    expect(result.created).toBe(true);
    expect(result.id).toBe("req-1");
    expect(admin._insert).toHaveBeenCalledWith({
      user_id: "u1",
      block_reason: "incidencia_abierta",
      estado: "abierta",
    });
    expect(sendPlatformEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        tipo: "admin_account_deletion_request",
        user_id: "u1",
        block_reason: "incidencia_abierta",
        request_id: "req-1",
      }),
    );
  });
});

describe("markReadyAccountDeletionRequests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveAccountAnonymizeBlockReason.mockResolvedValue(null);
    countActiveBookingsBlockingDelete.mockResolvedValue(0);
    sendPlatformEmail.mockResolvedValue({ ok: true, status: 200 });
  });

  it("marca lista_para_revisar y avisa sin cerrar la cuenta", async () => {
    const updateEqEstado = vi.fn(async () => ({ error: null }));
    const updateEqId = vi.fn(() => ({ eq: updateEqEstado }));
    const update = vi.fn(() => ({ eq: updateEqId }));

    const admin = {
      from: vi.fn((table) => {
        if (table === "account_deletion_requests") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                not: vi.fn(() => ({
                  order: vi.fn(() => ({
                    limit: vi.fn(async () => ({
                      data: [
                        {
                          id: "req-1",
                          user_id: "u1",
                          block_reason: "active_bookings",
                          estado: "abierta",
                        },
                      ],
                      error: null,
                    })),
                  })),
                })),
              })),
            })),
            update,
          };
        }
        return {};
      }),
      auth: {
        admin: {
          getUserById: vi.fn(async () => ({
            data: { user: { email: "u@test.com" } },
          })),
        },
      },
    };

    const stats = await markReadyAccountDeletionRequests(admin);
    expect(stats.marked_ready).toBe(1);
    expect(update).toHaveBeenCalledWith({ estado: "lista_para_revisar" });
    expect(sendPlatformEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        tipo: "admin_account_deletion_ready",
        request_id: "req-1",
      }),
    );
  });

  it("isAccountDeletionStillBlocked usa active_bookings", async () => {
    resolveAccountAnonymizeBlockReason.mockResolvedValueOnce(null);
    countActiveBookingsBlockingDelete.mockResolvedValueOnce(2);
    const status = await isAccountDeletionStillBlocked({}, "u1", "a@b.c");
    expect(status).toEqual({ blocked: true, reason: "active_bookings" });
  });
});

describe("plazo 25 días (responded_at = aviso único)", () => {
  it("shouldWarnAccountDeletionDeadline", () => {
    const now = new Date("2026-03-01T00:00:00.000Z");
    expect(
      shouldWarnAccountDeletionDeadline(
        {
          estado: "abierta",
          created_at: "2026-02-01T00:00:00.000Z",
          responded_at: null,
        },
        now,
      ),
    ).toBe(true);
    expect(
      shouldWarnAccountDeletionDeadline(
        {
          estado: "abierta",
          created_at: "2026-02-20T00:00:00.000Z",
          responded_at: null,
        },
        now,
      ),
    ).toBe(false);
    expect(
      shouldWarnAccountDeletionDeadline(
        {
          estado: "abierta",
          created_at: "2026-02-01T00:00:00.000Z",
          responded_at: "2026-02-28T00:00:00.000Z",
        },
        now,
      ),
    ).toBe(false);
  });

  it("notifyOverdue avisa una vez y marca responded_at (no cierra cuenta)", async () => {
    sendPlatformEmail.mockResolvedValue({ ok: true, status: 200 });
    const updateEq = vi.fn(() => ({
      is: vi.fn(async () => ({ error: null })),
    }));
    const update = vi.fn(() => ({ eq: updateEq }));
    const admin = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          in: vi.fn(() => ({
            is: vi.fn(() => ({
              is: vi.fn(() => ({
                lte: vi.fn(() => ({
                  order: vi.fn(() => ({
                    limit: vi.fn(async () => ({
                      data: [
                        {
                          id: "req-old",
                          user_id: "u1",
                          block_reason: "active_bookings",
                          estado: "abierta",
                          created_at: "2026-01-01T00:00:00.000Z",
                          responded_at: null,
                          resolved_at: null,
                        },
                      ],
                      error: null,
                    })),
                  })),
                })),
              })),
            })),
          })),
        })),
        update,
      })),
    };

    const stats = await notifyOverdueAccountDeletionRequests(admin, {
      now: new Date("2026-03-01T00:00:00.000Z"),
    });
    expect(stats.warned).toBe(1);
    expect(sendPlatformEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        tipo: "admin_account_deletion_deadline",
        request_id: "req-old",
      }),
    );
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ responded_at: expect.any(String) }),
    );
    expect(JSON.stringify(update.mock.calls)).not.toMatch(
      /anonymiz|deleteUser|ban/,
    );
  });
});

describe("cron diario cableado", () => {
  it("registra solicitud en 409 y diario llama al cron de solicitudes", () => {
    const route = readFileSync(
      join(process.cwd(), "app/api/auth/delete-account/route.js"),
      "utf8",
    );
    expect(route).toMatch(/registerAccountDeletionRequest/);
    expect(route).toMatch(/request_registered/);

    const diario = readFileSync(
      join(process.cwd(), "app/lib/cron/diario.js"),
      "utf8",
    );
    expect(diario).toMatch(/runAccountDeletionRequestsCron/);
    expect(diario).toMatch(/account_deletion_requests/);
    expect(diario).not.toMatch(/executeAccountAnonymizationAndBan/);
  });

  it("buildCronSummary en diario incluye cifras de cierre-cuenta", () => {
    const diario = readFileSync(
      join(process.cwd(), "app/lib/cron/diario.js"),
      "utf8",
    );
    expect(diario).toMatch(/cierre-cuenta: \$\{marked_ready\}\/\$\{scanned\} listas/);
    expect(diario).toMatch(/\$\{overdue_warned\}\/\$\{overdue_scanned\} avisos plazo/);
    expect(diario).toMatch(/account-deletion-requests: error/);
  });

  it("runAccountDeletionRequestsCron no rompe si falta la tabla", async () => {
    const admin = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            not: vi.fn(() => ({
              order: vi.fn(() => ({
                limit: vi.fn(async () => ({
                  data: null,
                  error: {
                    code: "42P01",
                    message: 'relation "account_deletion_requests" does not exist',
                  },
                })),
              })),
            })),
          })),
          in: vi.fn(() => ({
            is: vi.fn(() => ({
              is: vi.fn(() => ({
                lte: vi.fn(() => ({
                  order: vi.fn(() => ({
                    limit: vi.fn(async () => ({
                      data: null,
                      error: {
                        code: "42P01",
                        message:
                          'relation "account_deletion_requests" does not exist',
                      },
                    })),
                  })),
                })),
              })),
            })),
          })),
        })),
      })),
    };

    const stats = await runAccountDeletionRequestsCron({
      supabaseAdmin: admin,
    });
    expect(stats.marked_ready).toBe(0);
    expect(stats.errors.some((e) => /table_missing|42P01|does not exist/i.test(e))).toBe(
      true,
    );
  });
});
