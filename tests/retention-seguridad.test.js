import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

vi.mock("@/app/lib/send-platform-email", () => ({
  sendPlatformEmail: vi.fn(async () => ({ ok: true, status: 200 })),
}));

vi.mock("@/app/lib/email-sequence-recipients", () => ({
  isExcludedFromUserEmailSequences: vi.fn(() => false),
}));

vi.mock("@/app/lib/delete-account-execute", () => ({
  executeAccountAnonymizationAndBan: vi.fn(async () => ({ ok: true })),
}));

vi.mock("@/app/lib/delete-account-storage", () => ({
  extractMediaStoragePath: () => null,
}));

import { sendPlatformEmail } from "@/app/lib/send-platform-email";
import { isExcludedFromUserEmailSequences } from "@/app/lib/email-sequence-recipients";
import { executeAccountAnonymizationAndBan } from "@/app/lib/delete-account-execute";
import {
  assertRetentionSafe,
  CONSERVACION_PURGA_ACTIVA,
  effectiveEmailLogsDays,
  EMAIL_LOGS_MIN_DAYS,
  INACTIVE_WARNING_GRACE_DAYS,
  RETENTION,
  RETENTION_PROPOSED,
  RETENTION_UNTOUCHABLE_TABLES,
} from "@/app/lib/retention-policy";
import {
  bookingProtectsMessages,
  bookingRetentionEndIso,
  conversationMessageRetentionDecision,
  getInactiveAnonymizeBlockReason,
  hasCompletedInactiveGrace,
  isBookingIncidenciaTextEligibleForScrub,
  isClosedReportEligibleForScrub,
  isInactiveWarningStillValid,
  maxJointBookingEndIso,
  nextMessageCursor,
  shouldMarkInactiveWarning,
} from "@/app/lib/retention-guards";
import {
  jobBookingIncidenciaTexts,
  jobInactiveAccounts,
  jobMessages,
} from "@/app/lib/cron/retention-jobs";

describe("retention-policy: plazos off + proposed + email_logs floor", () => {
  it("RETENTION efectivo sigue en null (no activado)", () => {
    expect(RETENTION.MESSAGES_DAYS).toBeNull();
    expect(RETENTION.NOTIFICATIONS_READ_DAYS).toBeNull();
    expect(RETENTION.NOTIFICATIONS_UNREAD_DAYS).toBeNull();
    expect(RETENTION.REPORTS_RESOLVED_DAYS).toBeNull();
    expect(RETENTION.BOOKING_INCIDENCIA_TEXT_DAYS).toBeNull();
    expect(RETENTION.INACTIVE_ACCOUNT_DAYS).toBeNull();
    expect(RETENTION.EMAIL_LOGS_DAYS).toBeNull();
    expect(CONSERVACION_PURGA_ACTIVA).toBe(false);
  });

  it("RETENTION_PROPOSED alineado con privacidad 2026-12 §6", () => {
    expect(RETENTION_PROPOSED.MESSAGES_DAYS).toBe(365);
    expect(RETENTION_PROPOSED.NOTIFICATIONS_READ_DAYS).toBe(180);
    expect(RETENTION_PROPOSED.NOTIFICATIONS_UNREAD_DAYS).toBe(180);
    expect(RETENTION_PROPOSED.NOTIFICATIONS_READ_DAYS).toBe(
      RETENTION_PROPOSED.NOTIFICATIONS_UNREAD_DAYS,
    );
    expect(RETENTION_PROPOSED.REPORTS_RESOLVED_DAYS).toBe(365);
    expect(RETENTION_PROPOSED.BOOKING_INCIDENCIA_TEXT_DAYS).toBe(365);
    expect(RETENTION_PROPOSED.INACTIVE_ACCOUNT_DAYS).toBe(730);
    expect(RETENTION_PROPOSED.EMAIL_LOGS_DAYS).toBe(180);
    expect(RETENTION_PROPOSED.EMAIL_LOGS_DAYS).toBeGreaterThan(
      INACTIVE_WARNING_GRACE_DAYS,
    );
    expect(RETENTION_PROPOSED.EMAIL_LOGS_DAYS).toBeGreaterThanOrEqual(
      EMAIL_LOGS_MIN_DAYS,
    );
  });

  it("EMAIL_LOGS efectivo nunca baja de 30 días; 180 se respeta", () => {
    expect(effectiveEmailLogsDays(null)).toBeNull();
    expect(effectiveEmailLogsDays(7)).toBe(EMAIL_LOGS_MIN_DAYS);
    expect(effectiveEmailLogsDays(14)).toBe(EMAIL_LOGS_MIN_DAYS);
    expect(effectiveEmailLogsDays(30)).toBe(30);
    expect(effectiveEmailLogsDays(90)).toBe(90);
    expect(effectiveEmailLogsDays(180)).toBe(180);
  });

  it("assertRetentionSafe falla si un job intenta tocar tablas intocables", () => {
    for (const table of RETENTION_UNTOUCHABLE_TABLES) {
      expect(() => assertRetentionSafe([table])).toThrow(/intocable/);
    }
    expect(() => assertRetentionSafe(["bookings.precio_total"])).toThrow(
      /intocable/,
    );
    expect(() => assertRetentionSafe(["credito_debitos"])).toThrow(/intocable/);
    expect(() => assertRetentionSafe(["credito_abonos"])).toThrow(/intocable/);
    expect(() => assertRetentionSafe(["sin_comision_claims"])).toThrow(
      /intocable/,
    );
    expect(() => assertRetentionSafe(["proveedor_penalizaciones"])).toThrow(
      /intocable/,
    );
    expect(() => assertRetentionSafe(["cancelaciones"])).toThrow(/intocable/);
    expect(() => assertRetentionSafe(["user_consents"])).toThrow(/intocable/);
    expect(() => assertRetentionSafe(["messages", "notifications"])).not.toThrow();
  });
});

describe("retention-guards: aviso, gracia, bloqueos, messages, reports", () => {
  it("shouldMarkInactiveWarning solo con ok:true", () => {
    expect(shouldMarkInactiveWarning({ ok: true })).toBe(true);
    expect(shouldMarkInactiveWarning({ ok: false })).toBe(false);
    expect(shouldMarkInactiveWarning(null)).toBe(false);
    expect(shouldMarkInactiveWarning({})).toBe(false);
  });

  it("aviso inválido tras login posterior", () => {
    const warnedAt = "2024-01-01T00:00:00.000Z";
    expect(isInactiveWarningStillValid(warnedAt, "2023-12-01T00:00:00.000Z")).toBe(
      true,
    );
    expect(isInactiveWarningStillValid(warnedAt, "2024-01-02T00:00:00.000Z")).toBe(
      false,
    );
    expect(isInactiveWarningStillValid(null, "2024-01-02T00:00:00.000Z")).toBe(
      false,
    );
  });

  it("gracia exige 14 días completos", () => {
    const warnedAt = "2024-01-01T12:00:00.000Z";
    expect(
      hasCompletedInactiveGrace(warnedAt, 14, new Date("2024-01-15T11:59:00.000Z")),
    ).toBe(false);
    expect(
      hasCompletedInactiveGrace(warnedAt, 14, new Date("2024-01-15T12:00:00.000Z")),
    ).toBe(true);
  });

  it.each([
    ["admin_or_internal", { isAdminOrInternal: true }],
    ["deuda_pendiente", { deuda_pendiente: 10 }],
    ["saldo_pendiente_transferir", { saldo_pendiente_transferir: 5 }],
    ["credito_disponible", { credito_disponible: 1 }],
    ["reembolso_pendiente", { hasPendingOrFailedRefund: true }],
    ["incidencia_abierta", { hasOpenIncidencia: true }],
  ])("bloqueo %s", (reason, flags) => {
    expect(getInactiveAnonymizeBlockReason(flags)).toBe(reason);
  });

  it("sin bloqueos → null", () => {
    expect(
      getInactiveAnonymizeBlockReason({
        deuda_pendiente: 0,
        saldo_pendiente_transferir: 0,
        credito_disponible: 0,
      }),
    ).toBeNull();
  });

  it("mensajes protegidos por incidencia abierta o resuelta <12m", () => {
    expect(bookingProtectsMessages({ estado: "incidencia" })).toBe(true);
    expect(
      bookingProtectsMessages({
        estado: "incidencia_resuelta",
        resolucion_at: new Date().toISOString(),
      }),
    ).toBe(true);
    const old = new Date();
    old.setUTCFullYear(old.getUTCFullYear() - 2);
    expect(
      bookingProtectsMessages({
        estado: "incidencia_resuelta",
        resolucion_at: old.toISOString(),
      }),
    ).toBe(false);
    expect(bookingProtectsMessages({ estado: "completada" })).toBe(false);
  });

  it("reports: incluye desestimado y usa resolved_at si existe", () => {
    const cutoff = "2024-06-01T00:00:00.000Z";
    expect(
      isClosedReportEligibleForScrub(
        {
          estado: "desestimado",
          resolved_at: "2024-01-01T00:00:00.000Z",
          created_at: "2025-01-01T00:00:00.000Z",
        },
        cutoff,
      ),
    ).toBe(true);
    expect(
      isClosedReportEligibleForScrub(
        {
          estado: "resuelto",
          resolved_at: "2025-01-01T00:00:00.000Z",
          created_at: "2023-01-01T00:00:00.000Z",
        },
        cutoff,
      ),
    ).toBe(false);
    expect(
      isClosedReportEligibleForScrub(
        { estado: "pendiente", created_at: "2020-01-01T00:00:00.000Z" },
        cutoff,
      ),
    ).toBe(false);
  });

  it("nextMessageCursor avanza el lote (no se atasca)", () => {
    expect(nextMessageCursor([])).toBeNull();
    expect(
      nextMessageCursor([
        { id: "a", created_at: "2020-01-01T00:00:00.000Z" },
        { id: "b", created_at: "2020-01-02T00:00:00.000Z" },
      ]),
    ).toEqual({ id: "b", created_at: "2020-01-02T00:00:00.000Z" });
  });

  it("bookingRetentionEndIso usa completada_at o fecha_fin", () => {
    expect(
      bookingRetentionEndIso({
        completada_at: "2024-06-01T10:00:00.000Z",
        fecha_fin: "2024-05-01",
      }),
    ).toBe("2024-06-01T10:00:00.000Z");
    expect(bookingRetentionEndIso({ fecha_fin: "2024-05-01" })).toBe(
      "2024-05-01T23:59:59.999Z",
    );
    expect(bookingRetentionEndIso({ fecha_inicio: "2024-04-10" })).toBe(
      "2024-04-10T23:59:59.999Z",
    );
  });

  it("mensajes: con reserva → fin de reserva + sin actividad reciente; sin reserva → fallback", () => {
    const cutoff = "2025-01-01T00:00:00.000Z";
    expect(
      conversationMessageRetentionDecision({
        hasActiveBooking: true,
        cutoffIso: cutoff,
      }).mode,
    ).toBe("protected");

    const byBooking = conversationMessageRetentionDecision({
      jointBookings: [
        {
          estado: "completada",
          fecha_fin: "2023-01-01",
          completada_at: "2023-01-02T12:00:00.000Z",
        },
      ],
      lastMessageAt: "2024-12-01T00:00:00.000Z",
      cutoffIso: cutoff,
    });
    expect(byBooking.eligible).toBe(true);
    expect(byBooking.mode).toBe("booking_end");

    const bookingOldButChatRecent = conversationMessageRetentionDecision({
      jointBookings: [
        {
          estado: "completada",
          fecha_fin: "2023-01-01",
          completada_at: "2023-01-02T12:00:00.000Z",
        },
      ],
      lastMessageAt: "2025-06-01T00:00:00.000Z",
      cutoffIso: cutoff,
    });
    expect(bookingOldButChatRecent.eligible).toBe(false);
    expect(bookingOldButChatRecent.reason).toBe("recent_activity");

    const tooRecentBooking = conversationMessageRetentionDecision({
      jointBookings: [{ estado: "completada", fecha_fin: "2025-06-01" }],
      lastMessageAt: "2024-01-01T00:00:00.000Z",
      cutoffIso: cutoff,
    });
    expect(tooRecentBooking.eligible).toBe(false);
    expect(tooRecentBooking.mode).toBe("booking_end");

    const fallback = conversationMessageRetentionDecision({
      jointBookings: [],
      lastMessageAt: "2023-01-01T00:00:00.000Z",
      cutoffIso: cutoff,
    });
    expect(fallback.eligible).toBe(true);
    expect(fallback.mode).toBe("message_age_fallback");

    expect(
      maxJointBookingEndIso([
        { estado: "completada", fecha_fin: "2023-01-01" },
        { estado: "confirmada", fecha_fin: "2025-01-01" },
      ]),
    ).toBe("2023-01-01T23:59:59.999Z");
  });

  it("scrub textos incidencia_resuelta desde resolucion_at", () => {
    const cutoff = "2025-01-01T00:00:00.000Z";
    expect(
      isBookingIncidenciaTextEligibleForScrub(
        {
          estado: "incidencia_resuelta",
          resolucion_at: "2024-01-01T00:00:00.000Z",
        },
        cutoff,
      ),
    ).toBe(true);
    expect(
      isBookingIncidenciaTextEligibleForScrub(
        {
          estado: "incidencia_resuelta",
          resolucion_at: "2025-06-01T00:00:00.000Z",
        },
        cutoff,
      ),
    ).toBe(false);
    expect(
      isBookingIncidenciaTextEligibleForScrub(
        { estado: "incidencia", resolucion_at: "2020-01-01T00:00:00.000Z" },
        cutoff,
      ),
    ).toBe(false);
  });
});

function makeChain(result) {
  const chain = {};
  const methods = [
    "select",
    "eq",
    "neq",
    "in",
    "lt",
    "gt",
    "or",
    "not",
    "order",
    "limit",
    "range",
    "update",
    "delete",
    "insert",
  ];
  for (const m of methods) {
    chain[m] = vi.fn(() => chain);
  }
  chain.maybeSingle = vi.fn(async () => result);
  chain.then = undefined;
  // Make awaitable: supabase query builders are thenable
  chain[Symbol.toStringTag] = "Promise";
  const promise = Promise.resolve(result);
  chain.then = promise.then.bind(promise);
  chain.catch = promise.catch.bind(promise);
  return chain;
}

describe("jobInactiveAccounts: email fail, reaviso, bloqueos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isExcludedFromUserEmailSequences.mockReturnValue(false);
    sendPlatformEmail.mockResolvedValue({ ok: true, status: 200 });
    executeAccountAnonymizationAndBan.mockResolvedValue({ ok: true });
  });

  function buildAdmin({
    users = [],
    warning = null,
    profile = {},
    refunds = [],
    incidencias = [],
  }) {
    const emailLogsInsert = vi.fn(async () => ({ error: null }));
    const fromHandlers = {
      email_logs: () => {
        const chain = makeChain({ data: warning, error: null });
        chain.insert = emailLogsInsert;
        return chain;
      },
      profiles: () =>
        makeChain({
          data: {
            nombre: "Ana",
            deuda_pendiente: 0,
            saldo_pendiente_transferir: 0,
            credito_disponible: 0,
            ...profile,
          },
          error: null,
        }),
      bookings: () => {
        // Sequential calls: refunds cliente, refunds prov, inc cliente, inc prov
        return makeChain({ data: [], error: null });
      },
    };

    let bookingCall = 0;
    const admin = {
      auth: {
        admin: {
          listUsers: vi.fn(async ({ page }) => {
            if (page === 1) {
              return { data: { users }, error: null };
            }
            return { data: { users: [] }, error: null };
          }),
        },
      },
      from: vi.fn((table) => {
        if (table === "bookings") {
          bookingCall += 1;
          // 1: refund as cliente, 2: refund as prov, 3: inc as cliente, 4: inc as prov
          if (bookingCall === 1) {
            return makeChain({ data: refunds, error: null });
          }
          if (bookingCall === 3) {
            return makeChain({ data: incidencias, error: null });
          }
          return makeChain({ data: [], error: null });
        }
        return (fromHandlers[table] || (() => makeChain({ data: null, error: null })))();
      }),
      _emailLogsInsert: emailLogsInsert,
    };
    return admin;
  }

  const inactiveUser = {
    id: "user-1",
    email: "u@example.com",
    last_sign_in_at: "2020-01-01T00:00:00.000Z",
    created_at: "2019-01-01T00:00:00.000Z",
  };

  it("si el email falla, no inserta email_logs (no marca aviso)", async () => {
    // Force policy on for this test via dynamic import wouldn't work — monkey-patch RETENTION
    const prev = RETENTION.INACTIVE_ACCOUNT_DAYS;
    RETENTION.INACTIVE_ACCOUNT_DAYS = 730;
    try {
      sendPlatformEmail.mockResolvedValueOnce({
        ok: false,
        status: 400,
        error: "resend down",
      });
      const admin = buildAdmin({ users: [inactiveUser], warning: null });
      const result = await jobInactiveAccounts(admin, false);
      expect(sendPlatformEmail).toHaveBeenCalled();
      expect(admin._emailLogsInsert).not.toHaveBeenCalled();
      expect(result.details.email_failed).toBe(1);
      expect(result.details.warned).toBe(0);
    } finally {
      RETENTION.INACTIVE_ACCOUNT_DAYS = prev;
    }
  });

  it("reaviso si last_sign_in_at es posterior al aviso", async () => {
    const prev = RETENTION.INACTIVE_ACCOUNT_DAYS;
    RETENTION.INACTIVE_ACCOUNT_DAYS = 730;
    try {
      const admin = buildAdmin({
        users: [
          {
            ...inactiveUser,
            last_sign_in_at: "2024-06-01T00:00:00.000Z",
          },
        ],
        warning: { id: "log-1", enviado_at: "2024-01-01T00:00:00.000Z" },
      });
      // Still inactive relative to cutoff (730d) — use very old created/login for cutoff
      // Override: last_sign_in after warning but still older than cutoff
      const oldEnough = new Date();
      oldEnough.setUTCFullYear(oldEnough.getUTCFullYear() - 3);
      admin.auth.admin.listUsers = vi.fn(async ({ page }) => {
        if (page !== 1) return { data: { users: [] }, error: null };
        return {
          data: {
            users: [
              {
                id: "user-1",
                email: "u@example.com",
                last_sign_in_at: "2024-06-01T00:00:00.000Z",
                created_at: oldEnough.toISOString(),
              },
            ],
          },
          error: null,
        };
      });
      // Make user inactive: last_sign_in must be < cutoff. If last_sign_in is 2024-06 and today is 2026-12, 730d cutoff is ~2024-12, so 2024-06 is inactive. Good.

      await jobInactiveAccounts(admin, false);
      expect(sendPlatformEmail).toHaveBeenCalled();
      expect(admin._emailLogsInsert).toHaveBeenCalled();
      expect(executeAccountAnonymizationAndBan).not.toHaveBeenCalled();
    } finally {
      RETENTION.INACTIVE_ACCOUNT_DAYS = prev;
    }
  });

  it.each([
    ["deuda_pendiente", { deuda_pendiente: 20 }],
    ["saldo_pendiente_transferir", { saldo_pendiente_transferir: 3 }],
    ["credito_disponible", { credito_disponible: 15 }],
  ])("bloquea anonimización por %s", async (reason, profilePatch) => {
    const prev = RETENTION.INACTIVE_ACCOUNT_DAYS;
    RETENTION.INACTIVE_ACCOUNT_DAYS = 730;
    try {
      const warnedAt = new Date();
      warnedAt.setUTCDate(warnedAt.getUTCDate() - 20);
      const oldLogin = new Date();
      oldLogin.setUTCFullYear(oldLogin.getUTCFullYear() - 3);

      const admin = buildAdmin({
        users: [
          {
            id: "user-1",
            email: "u@example.com",
            last_sign_in_at: oldLogin.toISOString(),
            created_at: oldLogin.toISOString(),
          },
        ],
        warning: { id: "log-1", enviado_at: warnedAt.toISOString() },
        profile: profilePatch,
      });

      const result = await jobInactiveAccounts(admin, false);
      expect(executeAccountAnonymizationAndBan).not.toHaveBeenCalled();
      expect(result.details.blocked.some((b) => b.reason === reason)).toBe(true);
    } finally {
      RETENTION.INACTIVE_ACCOUNT_DAYS = prev;
    }
  });

  it("bloquea por reembolso pendiente", async () => {
    const prev = RETENTION.INACTIVE_ACCOUNT_DAYS;
    RETENTION.INACTIVE_ACCOUNT_DAYS = 730;
    try {
      const warnedAt = new Date();
      warnedAt.setUTCDate(warnedAt.getUTCDate() - 20);
      const oldLogin = new Date();
      oldLogin.setUTCFullYear(oldLogin.getUTCFullYear() - 3);
      const admin = buildAdmin({
        users: [
          {
            id: "user-1",
            email: "u@example.com",
            last_sign_in_at: oldLogin.toISOString(),
            created_at: oldLogin.toISOString(),
          },
        ],
        warning: { id: "log-1", enviado_at: warnedAt.toISOString() },
        refunds: [{ id: "b1" }],
      });
      const result = await jobInactiveAccounts(admin, false);
      expect(executeAccountAnonymizationAndBan).not.toHaveBeenCalled();
      expect(
        result.details.blocked.some((b) => b.reason === "reembolso_pendiente"),
      ).toBe(true);
    } finally {
      RETENTION.INACTIVE_ACCOUNT_DAYS = prev;
    }
  });

  it("bloquea por incidencia abierta", async () => {
    const prev = RETENTION.INACTIVE_ACCOUNT_DAYS;
    RETENTION.INACTIVE_ACCOUNT_DAYS = 730;
    try {
      const warnedAt = new Date();
      warnedAt.setUTCDate(warnedAt.getUTCDate() - 20);
      const oldLogin = new Date();
      oldLogin.setUTCFullYear(oldLogin.getUTCFullYear() - 3);
      const admin = buildAdmin({
        users: [
          {
            id: "user-1",
            email: "u@example.com",
            last_sign_in_at: oldLogin.toISOString(),
            created_at: oldLogin.toISOString(),
          },
        ],
        warning: { id: "log-1", enviado_at: warnedAt.toISOString() },
        incidencias: [{ id: "b-inc" }],
      });
      const result = await jobInactiveAccounts(admin, false);
      expect(executeAccountAnonymizationAndBan).not.toHaveBeenCalled();
      expect(
        result.details.blocked.some((b) => b.reason === "incidencia_abierta"),
      ).toBe(true);
    } finally {
      RETENTION.INACTIVE_ACCOUNT_DAYS = prev;
    }
  });

  it("excluye admin/interna", async () => {
    const prev = RETENTION.INACTIVE_ACCOUNT_DAYS;
    RETENTION.INACTIVE_ACCOUNT_DAYS = 730;
    try {
      isExcludedFromUserEmailSequences.mockReturnValue(true);
      const oldLogin = new Date();
      oldLogin.setUTCFullYear(oldLogin.getUTCFullYear() - 3);
      const admin = buildAdmin({
        users: [
          {
            id: "admin-1",
            email: "soporte@homeandheart.es",
            last_sign_in_at: oldLogin.toISOString(),
            created_at: oldLogin.toISOString(),
          },
        ],
      });
      const result = await jobInactiveAccounts(admin, false);
      expect(sendPlatformEmail).not.toHaveBeenCalled();
      expect(executeAccountAnonymizationAndBan).not.toHaveBeenCalled();
      expect(
        result.details.blocked.some((b) => b.reason === "admin_or_internal"),
      ).toBe(true);
    } finally {
      RETENTION.INACTIVE_ACCOUNT_DAYS = prev;
    }
  });
});

describe("jobMessages: incidencia + fin de reserva + cursor", () => {
  it("no anonimiza si hay incidencia entre participantes y avanza cursor", async () => {
    const prev = RETENTION.MESSAGES_DAYS;
    RETENTION.MESSAGES_DAYS = 365;
    try {
      const old = new Date();
      old.setUTCFullYear(old.getUTCFullYear() - 2);
      const msgsPage1 = [
        {
          id: "m1",
          conversation_id: "c1",
          content: "hola",
          created_at: old.toISOString(),
        },
      ];

      let messagesCalls = 0;
      let bookingsCalls = 0;

      const admin = {
        from: vi.fn((table) => {
          if (table === "messages") {
            messagesCalls += 1;
            if (messagesCalls === 1) {
              return makeChain({ data: msgsPage1, error: null });
            }
            if (messagesCalls === 2) {
              return makeChain({
                data: [{ conversation_id: "c1", created_at: old.toISOString() }],
                error: null,
              });
            }
            return makeChain({ data: [], error: null });
          }
          if (table === "conversations") {
            return makeChain({
              data: [
                {
                  id: "c1",
                  participant_a_id: "a",
                  participant_b_id: "b",
                },
              ],
              error: null,
            });
          }
          if (table === "bookings") {
            bookingsCalls += 1;
            // 1-2: active checks empty; 3: incidencia asCliente hit
            if (bookingsCalls === 3) {
              return makeChain({
                data: [
                  {
                    id: "bk1",
                    estado: "incidencia",
                    resolucion_at: null,
                    services: { proveedor_id: "b" },
                  },
                ],
                error: null,
              });
            }
            return makeChain({ data: [], error: null });
          }
          return makeChain({ data: [], error: null });
        }),
      };

      const result = await jobMessages(admin, false);
      expect(result.affected).toBe(0);
      expect(result.details.skipped_incidencia_or_active).toBeGreaterThan(0);
      expect(result.details.cursor_advanced).toBe(true);
      expect(result.details.pages).toBeGreaterThanOrEqual(1);
    } finally {
      RETENTION.MESSAGES_DAYS = prev;
    }
  });

  function buildMessagesAdmin({
    msgCreatedAt,
    lastMessageAt,
    bookingFechaFin,
    bookingCompletadaAt,
  }) {
    const msgsPage1 = [
      {
        id: "m1",
        conversation_id: "c1",
        content: "hola",
        created_at: msgCreatedAt,
      },
    ];
    let messagesCalls = 0;
    let bookingsCalls = 0;
    const updateChain = makeChain({ data: null, error: null });
    const admin = {
      from: vi.fn((table) => {
        if (table === "messages") {
          messagesCalls += 1;
          if (messagesCalls === 1) {
            // Query con .lt(created_at, cutoff): si el mensaje es reciente,
            // el mock aún puede devolverlo; el job/decision deben filtrar.
            const cutoffMs = Date.now() - 365 * 24 * 60 * 60 * 1000;
            const inQueryWindow = new Date(msgCreatedAt).getTime() < cutoffMs;
            return makeChain({
              data: inQueryWindow ? msgsPage1 : [],
              error: null,
            });
          }
          if (messagesCalls === 2) {
            return makeChain({
              data: [
                {
                  conversation_id: "c1",
                  created_at: lastMessageAt,
                },
              ],
              error: null,
            });
          }
          if (messagesCalls === 3) {
            return updateChain;
          }
          return makeChain({ data: [], error: null });
        }
        if (table === "conversations") {
          return makeChain({
            data: [
              {
                id: "c1",
                participant_a_id: "a",
                participant_b_id: "b",
              },
            ],
            error: null,
          });
        }
        if (table === "bookings") {
          bookingsCalls += 1;
          // 1-2 active empty; 3-4 incidencia empty; 5 joint asCliente
          if (bookingsCalls === 5) {
            return makeChain({
              data: [
                {
                  id: "bk1",
                  estado: "completada",
                  fecha_fin: bookingFechaFin,
                  completada_at: bookingCompletadaAt,
                  services: { proveedor_id: "b" },
                },
              ],
              error: null,
            });
          }
          return makeChain({ data: [], error: null });
        }
        return makeChain({ data: [], error: null });
      }),
      _updateChain: updateChain,
    };
    return admin;
  }

  it("(a) reserva hace 13 meses + mensaje de ayer → NO anonimiza", async () => {
    const prev = RETENTION.MESSAGES_DAYS;
    RETENTION.MESSAGES_DAYS = 365;
    try {
      const yesterday = new Date();
      yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      const end13m = new Date();
      end13m.setUTCMonth(end13m.getUTCMonth() - 13);
      const admin = buildMessagesAdmin({
        msgCreatedAt: yesterday.toISOString(),
        lastMessageAt: yesterday.toISOString(),
        bookingFechaFin: end13m.toISOString().slice(0, 10),
        bookingCompletadaAt: end13m.toISOString(),
      });
      const result = await jobMessages(admin, false);
      expect(result.affected).toBe(0);
      expect(admin._updateChain.update).not.toHaveBeenCalled();
    } finally {
      RETENTION.MESSAGES_DAYS = prev;
    }
  });

  it("(b) reserva hace 13 meses + último mensaje hace 13 meses → sí anonimiza", async () => {
    const prev = RETENTION.MESSAGES_DAYS;
    RETENTION.MESSAGES_DAYS = 365;
    try {
      const end13m = new Date();
      end13m.setUTCMonth(end13m.getUTCMonth() - 13);
      const admin = buildMessagesAdmin({
        msgCreatedAt: end13m.toISOString(),
        lastMessageAt: end13m.toISOString(),
        bookingFechaFin: end13m.toISOString().slice(0, 10),
        bookingCompletadaAt: end13m.toISOString(),
      });
      const result = await jobMessages(admin, false);
      expect(result.affected).toBe(1);
      expect(result.details.by_booking_end).toBe(1);
      expect(admin._updateChain.update).toHaveBeenCalled();
    } finally {
      RETENTION.MESSAGES_DAYS = prev;
    }
  });

  it("(c) reserva terminada hace 6 meses → no anonimiza", async () => {
    const prev = RETENTION.MESSAGES_DAYS;
    RETENTION.MESSAGES_DAYS = 365;
    try {
      const end6m = new Date();
      end6m.setUTCMonth(end6m.getUTCMonth() - 6);
      const msgOld = new Date();
      msgOld.setUTCMonth(msgOld.getUTCMonth() - 13);
      const admin = buildMessagesAdmin({
        msgCreatedAt: msgOld.toISOString(),
        lastMessageAt: msgOld.toISOString(),
        bookingFechaFin: end6m.toISOString().slice(0, 10),
        bookingCompletadaAt: end6m.toISOString(),
      });
      const result = await jobMessages(admin, false);
      expect(result.affected).toBe(0);
      expect(admin._updateChain.update).not.toHaveBeenCalled();
    } finally {
      RETENTION.MESSAGES_DAYS = prev;
    }
  });
});

describe("jobBookingIncidenciaTexts", () => {
  it("en dry_run cuenta filas a scrubear sin update", async () => {
    const prev = RETENTION.BOOKING_INCIDENCIA_TEXT_DAYS;
    RETENTION.BOOKING_INCIDENCIA_TEXT_DAYS = 365;
    try {
      const old = new Date();
      old.setUTCFullYear(old.getUTCFullYear() - 2);
      const admin = {
        from: vi.fn(() =>
          makeChain({
            data: [
              {
                id: "b1",
                estado: "incidencia_resuelta",
                resolucion_at: old.toISOString(),
                comentario_problema: "roto",
                resolucion_nota: "reembolsado",
              },
            ],
            error: null,
          }),
        ),
      };
      const result = await jobBookingIncidenciaTexts(admin, true);
      expect(result.affected).toBe(1);
      expect(result.details.action).toBe("would_scrub_texts");
      expect(result.details.columns).toEqual([
        "comentario_problema",
        "resolucion_nota",
      ]);
    } finally {
      RETENTION.BOOKING_INCIDENCIA_TEXT_DAYS = prev;
    }
  });
});
