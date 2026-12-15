import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { addMonthsUtc } from "@/app/lib/conservacion";
import {
  COOKIE_CONSENT_MAX_MONTHS,
  COOKIE_NOTICE_STORAGE_KEY,
  COOKIE_NOTICE_VERSION,
  COOKIE_VISITOR_ID_KEY,
  hasValidConsentDecision,
  isCookieConsentExpired,
  markCookieConsentServerSynced,
  readCookieConsent,
  retryPendingCookieConsentSync,
  saveCookieConsent,
  syncCookieConsentToServer,
} from "@/app/lib/cookie-notice";
import { validateCookieConsentPayload } from "@/app/lib/cookie-consent-server";
import { runCookiesPurgaCron } from "@/app/lib/cron/cookies-purga";
import { CONSERVACION_PURGA_ACTIVA } from "@/app/lib/retention-policy";

vi.mock("server-only", () => ({}));

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

const VISITOR = "a1b2c3d4-e5f6-4789-a012-3456789abcde";

describe("caducidad cookies 24 meses", () => {
  it("constante y helpers de límite exacto / antes / después", () => {
    expect(COOKIE_CONSENT_MAX_MONTHS).toBe(24);
    const decided = new Date("2024-06-15T12:00:00.000Z");
    const exact = addMonthsUtc(decided, 24);
    const before = new Date(exact.getTime() - 1000);
    const after = new Date(exact.getTime() + 1000);

    expect(isCookieConsentExpired(decided.toISOString(), exact)).toBe(false);
    expect(isCookieConsentExpired(decided.toISOString(), before)).toBe(false);
    expect(isCookieConsentExpired(decided.toISOString(), after)).toBe(true);

    const consent = {
      version: COOKIE_NOTICE_VERSION,
      analytics: true,
      advertising: false,
      decided_at: decided.toISOString(),
    };
    expect(hasValidConsentDecision(consent, COOKIE_NOTICE_VERSION, exact)).toBe(
      true,
    );
    expect(hasValidConsentDecision(consent, COOKIE_NOTICE_VERSION, before)).toBe(
      true,
    );
    expect(hasValidConsentDecision(consent, COOKIE_NOTICE_VERSION, after)).toBe(
      false,
    );
  });
});

describe("validateCookieConsentPayload", () => {
  const now = new Date("2026-12-15T12:00:00.000Z");

  it("acepta payload válido", () => {
    const result = validateCookieConsentPayload(
      {
        visitor_id: VISITOR,
        version: "2026-07",
        analitica: true,
        publicidad: false,
        decided_at: "2026-12-15T11:59:00.000Z",
        user_id: "should-be-ignored-by-route",
      },
      { now },
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.analitica).toBe(true);
      expect(result.value.publicidad).toBe(false);
      expect(result.value.visitor_id).toBe(VISITOR);
    }
  });

  it("rechaza visitor_id / decided_at futuro / stale / tipos", () => {
    expect(
      validateCookieConsentPayload(
        {
          visitor_id: "no-uuid",
          version: "2026-07",
          analitica: true,
          publicidad: false,
          decided_at: now.toISOString(),
        },
        { now },
      ).ok,
    ).toBe(false);

    expect(
      validateCookieConsentPayload(
        {
          visitor_id: VISITOR,
          version: "2026-07",
          analitica: true,
          publicidad: false,
          decided_at: "2026-12-15T13:00:00.000Z",
        },
        { now },
      ).code,
    ).toBe("decided_at_future");

    expect(
      validateCookieConsentPayload(
        {
          visitor_id: VISITOR,
          version: "2026-07",
          analitica: true,
          publicidad: false,
          decided_at: "2026-12-15T11:00:00.000Z",
        },
        { now },
      ).code,
    ).toBe("decided_at_stale");

    expect(
      validateCookieConsentPayload(
        {
          visitor_id: VISITOR,
          version: "2026-07",
          analitica: "yes",
          publicidad: false,
          decided_at: now.toISOString(),
        },
        { now },
      ).ok,
    ).toBe(false);
  });
});

describe("endpoint ignora user_id del cuerpo", () => {
  it("la ruta borra user_id/userId antes de validar/insertar", () => {
    const src = readFileSync(
      join(process.cwd(), "app/api/cookie-consent/route.js"),
      "utf8",
    );
    expect(src).toMatch(/delete body\.user_id/);
    expect(src).toMatch(/delete body\.userId/);
    expect(src).toMatch(/supabase\.auth\.getUser/);
    expect(src).not.toMatch(/body\.user_id\s*\|\|/);
  });
});

describe("sync local: fallo de red no rompe", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("crypto", {
      randomUUID: () => VISITOR,
    });
    vi.stubGlobal("window", {
      localStorage: globalThis.localStorage,
      dispatchEvent: () => true,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("save marca server_synced false; fallo de fetch no lanza", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );

    const next = saveCookieConsent({ analytics: true, advertising: false });
    expect(next.server_synced).toBe(false);
    expect(localStorage.getItem(COOKIE_VISITOR_ID_KEY)).toBeNull();

    const ok = await syncCookieConsentToServer(next);
    expect(ok).toBe(false);
    expect(readCookieConsent()?.server_synced).toBe(false);
    expect(hasValidConsentDecision(readCookieConsent())).toBe(true);
  });

  it("reintenta si server_synced=false y marca true si OK", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) })),
    );

    saveCookieConsent({ analytics: false, advertising: false });
    expect(readCookieConsent()?.server_synced).toBe(false);

    const ok = await retryPendingCookieConsentSync();
    expect(ok).toBe(true);
    expect(readCookieConsent()?.server_synced).toBe(true);
    expect(localStorage.getItem(COOKIE_VISITOR_ID_KEY)).toBe(VISITOR);

    const again = await retryPendingCookieConsentSync();
    expect(again).toBe(false);
  });

  it("markCookieConsentServerSynced actualiza solo la marca", () => {
    saveCookieConsent({ analytics: true, advertising: true });
    markCookieConsentServerSynced(true);
    expect(readCookieConsent()?.server_synced).toBe(true);
  });
});

describe("cookies-purga dry-run vs activa", () => {
  it("flag por defecto en false", () => {
    expect(CONSERVACION_PURGA_ACTIVA).toBe(false);
  });

  function makeAdmin(rows) {
    const deleted = [];
    const store = [...rows];
    return {
      deleted,
      from(table) {
        expect(table).toBe("cookie_consent_log");
        return {
          select() {
            return {
              lt() {
                return {
                  order() {
                    return {
                      range: async (from, to) => ({
                        data: store.slice(from, to + 1),
                        error: null,
                      }),
                    };
                  },
                };
              },
            };
          },
          delete() {
            return {
              in(_col, ids) {
                deleted.push(...ids);
                for (const id of ids) {
                  const idx = store.findIndex((r) => r.id === id);
                  if (idx >= 0) store.splice(idx, 1);
                }
                return {
                  select: async () => ({
                    data: ids.map((id) => ({ id })),
                    error: null,
                  }),
                };
              },
            };
          },
        };
      },
    };
  }

  it("dry-run cuenta y no borra; activa sí", async () => {
    const now = new Date("2026-12-15T12:00:00.000Z");
    const rows = [
      { id: "c1", decided_at: "2024-01-01T00:00:00.000Z" },
      { id: "c2", decided_at: "2020-06-01T00:00:00.000Z" },
    ];

    const dryAdmin = makeAdmin(rows);
    const dry = await runCookiesPurgaCron({
      supabaseAdmin: dryAdmin,
      now,
      activa: false,
    });
    expect(dry.dry_run).toBe(true);
    expect(dry.would_delete).toBe(2);
    expect(dry.deleted).toBe(0);
    expect(dryAdmin.deleted).toEqual([]);

    const liveAdmin = makeAdmin(rows);
    const live = await runCookiesPurgaCron({
      supabaseAdmin: liveAdmin,
      now,
      activa: true,
    });
    expect(live.dry_run).toBe(false);
    expect(live.deleted).toBe(2);
    expect(liveAdmin.deleted.sort()).toEqual(["c1", "c2"]);
  });

  it("diario cablea cookies-purga", () => {
    const diario = readFileSync(
      join(process.cwd(), "app/lib/cron/diario.js"),
      "utf8",
    );
    expect(diario).toMatch(/runCookiesPurgaCron/);
    expect(diario).toMatch(/cookies: dry-run/);
  });
});

describe("migración cookie_consent_log", () => {
  it("tabla con RLS, índices y sin IP/UA", () => {
    const sql = readFileSync(
      join(
        process.cwd(),
        "supabase/migrations/20261215220000_cookie_consent_log.sql",
      ),
      "utf8",
    );
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.cookie_consent_log/);
    expect(sql).toMatch(/visitor_id uuid NOT NULL/);
    expect(sql).toMatch(/REFERENCES auth\.users\(id\) ON DELETE SET NULL/);
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(
      /REVOKE ALL ON TABLE public\.cookie_consent_log FROM anon, authenticated/,
    );
    expect(sql).not.toMatch(/ip_address|user_agent/i);
  });
});

describe("export incluye cookie_consent_log", () => {
  it("buildUserDataExport pide filas por user_id", () => {
    const src = readFileSync(
      join(process.cwd(), "app/lib/export-user-data.js"),
      "utf8",
    );
    expect(src).toMatch(/cookie_consent_log/);
    expect(src).toMatch(/cookies_consentimiento/);
  });
});
