import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("server-only", () => ({}));

vi.mock("@/app/lib/send-platform-email", () => ({
  sendPlatformEmail: vi.fn(async () => ({ ok: true, status: 200 })),
}));
import {
  computeAntifraudeAnchorAt,
  computeConsentConservarHasta,
  isConsentConservacionExpired,
  resolvePremioResolutionAt,
  shouldPurgeAntifraudeFingerprint,
} from "@/app/lib/conservacion";
import {
  planRegisterLegalVersion,
  sha256Hex,
} from "@/app/lib/legal-document-versions";
import {
  CONSERVACION_PURGA_ACTIVA,
  RETENTION_UNTOUCHABLE_TABLES,
} from "@/app/lib/retention-policy";
import { runConservacionPurgaCron } from "@/app/lib/cron/conservacion-purga";
import { runAntifraudePurgaCron } from "@/app/lib/cron/antifraude-purga";
import {
  getProfileInitials,
  isUsableProfilePhotoSrc,
} from "@/app/components/ProfileAvatar";

const MIGRATION = readFileSync(
  join(
    process.cwd(),
    "supabase/migrations/20261215210000_conservacion_y_pulido.sql",
  ),
  "utf8",
);

const BASELINE = readFileSync(
  join(
    process.cwd(),
    "supabase/migrations/20261215140100_archivo_fiscal_credito.sql",
  ),
  "utf8",
);

describe("conservar_hasta (+5 años tras cierre)", () => {
  it("calcula fecha UTC de cierre + 5 años", () => {
    expect(computeConsentConservarHasta("2024-06-15T12:00:00.000Z")).toBe(
      "2029-06-15",
    );
    expect(computeConsentConservarHasta("2026-12-15T23:30:00.000Z")).toBe(
      "2031-12-15",
    );
  });

  it("purge solo si conservar_hasta < hoy", () => {
    const today = new Date("2026-12-15T12:00:00Z");
    expect(
      isConsentConservacionExpired({ conservar_hasta: "2020-01-01" }, today),
    ).toBe(true);
    expect(
      isConsentConservacionExpired({ conservar_hasta: "2030-01-01" }, today),
    ).toBe(false);
    expect(isConsentConservacionExpired({ conservar_hasta: null }, today)).toBe(
      false,
    );
  });
});

describe("migración conservacion: delete_account_anonymize", () => {
  it("añade conservar_hasta con índice parcial", () => {
    expect(MIGRATION).toMatch(
      /ADD COLUMN IF NOT EXISTS conservar_hasta date NULL/,
    );
    expect(MIGRATION).toMatch(/user_consents_conservar_hasta_idx/);
    expect(MIGRATION).toMatch(/WHERE conservar_hasta IS NOT NULL/);
  });

  it("deja de anular IP y marca conservar_hasta = cierre + 5 años", () => {
    expect(MIGRATION).not.toMatch(
      /UPDATE public\.user_consents\s+SET\s+ip_address = NULL/,
    );
    expect(MIGRATION).toMatch(
      /SET conservar_hasta = \(\(now\(\) AT TIME ZONE 'utc'\)::date \+ INTERVAL '5 years'\)::date/,
    );
    expect(BASELINE).toMatch(
      /UPDATE public\.user_consents\s+SET\s+ip_address = NULL/,
    );
  });

  it("mantiene user_consents intocable para retención genérica", () => {
    expect(RETENTION_UNTOUCHABLE_TABLES).toContain("user_consents");
    expect(CONSERVACION_PURGA_ACTIVA).toBe(false);
  });

  it("crea legal_document_versions con RLS y sin acceso anon/authenticated", () => {
    expect(MIGRATION).toMatch(
      /CREATE TABLE IF NOT EXISTS public\.legal_document_versions/,
    );
    expect(MIGRATION).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(MIGRATION).toMatch(
      /REVOKE ALL ON TABLE public\.legal_document_versions FROM anon, authenticated/,
    );
    expect(MIGRATION).toMatch(
      /UNIQUE \(document_type, language, version\)/,
    );
  });
});

describe("antifraude 12 meses", () => {
  it("resuelve fecha de premio concedido/denegado", () => {
    expect(
      resolvePremioResolutionAt({
        resultado: "retenido",
        resuelto_at: null,
        created_at: "2025-01-01T00:00:00Z",
      }),
    ).toBeNull();

    expect(
      resolvePremioResolutionAt({
        resultado: "concedido",
        created_at: "2025-01-01T00:00:00Z",
      })?.toISOString(),
    ).toBe("2025-01-01T00:00:00.000Z");

    expect(
      resolvePremioResolutionAt({
        resultado: "retenido",
        resolucion: "denegado",
        resuelto_at: "2025-06-01T12:00:00Z",
        created_at: "2025-01-01T00:00:00Z",
      })?.toISOString(),
    ).toBe("2025-06-01T12:00:00.000Z");
  });

  it("ancla en último premio o en created_at de la huella", () => {
    const created = "2024-01-01T00:00:00Z";
    expect(
      computeAntifraudeAnchorAt({
        fingerprintCreatedAt: created,
        premioLogs: [],
      }).toISOString(),
    ).toBe("2024-01-01T00:00:00.000Z");

    expect(
      computeAntifraudeAnchorAt({
        fingerprintCreatedAt: created,
        premioLogs: [
          {
            resultado: "concedido",
            created_at: "2025-03-01T00:00:00Z",
          },
        ],
      }).toISOString(),
    ).toBe("2025-03-01T00:00:00.000Z");
  });

  it("purga tras 12 meses desde la ancla", () => {
    const now = new Date("2026-04-01T00:00:00Z");
    expect(
      shouldPurgeAntifraudeFingerprint("2025-03-01T00:00:00Z", now),
    ).toBe(true);
    expect(
      shouldPurgeAntifraudeFingerprint("2025-05-01T00:00:00Z", now),
    ).toBe(false);
  });
});

describe("jobs dry-run vs activa", () => {
  function makeConsentsAdmin(rows) {
    const deleted = [];
    return {
      deleted,
      from(table) {
        expect(table).toBe("user_consents");
        return {
          select() {
            return {
              not() {
                return {
                  lt() {
                    return {
                      order() {
                        return {
                          range: async () => ({ data: rows, error: null }),
                        };
                      },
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

  function makeFingerprintsAdmin(fps, logsByUser = {}) {
    const deleted = [];
    return {
      deleted,
      from(table) {
        if (table === "user_card_fingerprints") {
          return {
            select() {
              return {
                order() {
                  return {
                    range: async () => ({ data: fps, error: null }),
                  };
                },
              };
            },
            delete() {
              return {
                in(_col, ids) {
                  deleted.push(...ids);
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
        }
        if (table === "referidos_premios_log") {
          return {
            select() {
              return {
                eq(_col, userId) {
                  return Promise.resolve({
                    data: logsByUser[userId] || [],
                    error: null,
                  });
                },
              };
            },
          };
        }
        throw new Error(`unexpected table ${table}`);
      },
    };
  }

  it("conservacion dry-run no borra; activa sí", async () => {
    const rows = [
      { id: "c1", conservar_hasta: "2020-01-01" },
      { id: "c2", conservar_hasta: "2035-01-01" },
    ];
    const dryAdmin = makeConsentsAdmin(rows);
    const dry = await runConservacionPurgaCron({
      supabaseAdmin: dryAdmin,
      now: new Date("2026-12-15T12:00:00Z"),
      activa: false,
    });
    expect(dry.dry_run).toBe(true);
    expect(dry.would_delete).toBe(1);
    expect(dry.deleted).toBe(0);
    expect(dryAdmin.deleted).toEqual([]);

    const liveAdmin = makeConsentsAdmin(rows);
    const live = await runConservacionPurgaCron({
      supabaseAdmin: liveAdmin,
      now: new Date("2026-12-15T12:00:00Z"),
      activa: true,
    });
    expect(live.dry_run).toBe(false);
    expect(live.would_delete).toBe(1);
    expect(live.deleted).toBe(1);
    expect(liveAdmin.deleted).toEqual(["c1"]);
  });

  it("antifraude dry-run no borra; activa sí", async () => {
    const fps = [
      {
        id: "f1",
        user_id: "u1",
        created_at: "2024-01-01T00:00:00Z",
      },
    ];
    const dryAdmin = makeFingerprintsAdmin(fps);
    const dry = await runAntifraudePurgaCron({
      supabaseAdmin: dryAdmin,
      now: new Date("2026-12-15T12:00:00Z"),
      activa: false,
    });
    expect(dry.dry_run).toBe(true);
    expect(dry.would_delete).toBe(1);
    expect(dry.deleted).toBe(0);
    expect(dryAdmin.deleted).toEqual([]);

    const liveAdmin = makeFingerprintsAdmin(fps);
    const live = await runAntifraudePurgaCron({
      supabaseAdmin: liveAdmin,
      now: new Date("2026-12-15T12:00:00Z"),
      activa: true,
    });
    expect(live.deleted).toBe(1);
    expect(liveAdmin.deleted).toEqual(["f1"]);
  });

  it("antifraude activa: lote mezclado avanza offset y borra todas las vencidas", async () => {
    // BATCH_SIZE=100: 150 huellas intercaladas (vencida / vigente) en varios lotes.
    const now = new Date("2026-12-15T12:00:00Z");
    const expiredAt = "2024-01-01T00:00:00Z";
    const freshAt = "2026-06-01T00:00:00Z";
    /** @type {{ id: string, user_id: string, created_at: string }[]} */
    let store = [];
    const expectedExpired = [];
    for (let i = 0; i < 150; i += 1) {
      const id = `f${String(i).padStart(3, "0")}`;
      const expired = i % 2 === 0;
      store.push({
        id,
        user_id: `u${i % 7}`,
        created_at: expired ? expiredAt : freshAt,
      });
      if (expired) expectedExpired.push(id);
    }

    const deleted = [];
    let rangeCalls = 0;
    const admin = {
      from(table) {
        if (table === "user_card_fingerprints") {
          return {
            select() {
              return {
                order() {
                  return {
                    range: async (from, to) => {
                      rangeCalls += 1;
                      const slice = store.slice(from, to + 1);
                      return { data: slice, error: null };
                    },
                  };
                },
              };
            },
            delete() {
              return {
                in(_col, ids) {
                  const idSet = new Set(ids);
                  deleted.push(...ids);
                  store = store.filter((row) => !idSet.has(row.id));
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
        }
        if (table === "referidos_premios_log") {
          return {
            select() {
              return {
                eq() {
                  return Promise.resolve({ data: [], error: null });
                },
              };
            },
          };
        }
        throw new Error(`unexpected table ${table}`);
      },
    };

    const result = await runAntifraudePurgaCron({
      supabaseAdmin: admin,
      now,
      activa: true,
    });

    expect(result.errors).toEqual([]);
    expect(result.deleted).toBe(expectedExpired.length);
    expect(deleted.sort()).toEqual([...expectedExpired].sort());
    expect(store.every((row) => row.created_at === freshAt)).toBe(true);
    expect(store).toHaveLength(150 - expectedExpired.length);
    // Sin atasco: termina en pocas pasadas (2–3 lotes), no agota el guard.
    expect(rangeCalls).toBeLessThan(20);
    expect(rangeCalls).toBeGreaterThanOrEqual(2);
  });

  it("diario.js cablea los jobs y resume dry-run", () => {
    const diario = readFileSync(
      join(process.cwd(), "app/lib/cron/diario.js"),
      "utf8",
    );
    expect(diario).toMatch(/runConservacionPurgaCron/);
    expect(diario).toMatch(/runAntifraudePurgaCron/);
    expect(diario).toMatch(/conservacion: dry-run/);
    expect(diario).toMatch(/antifraude: dry-run/);
  });
});

describe("legal_document_versions (hash + cierre)", () => {
  it("calcula sha256 estable", () => {
    const { createHash } = require("node:crypto");
    const expected = createHash("sha256").update("hola", "utf8").digest("hex");
    expect(sha256Hex("hola")).toBe(expected);
    expect(sha256Hex("hola")).toBe(sha256Hex("hola"));
    expect(sha256Hex("hola")).not.toBe(sha256Hex("adios"));
  });

  it("planifica insert y cierre de la versión anterior", () => {
    const now = new Date("2026-12-15T10:00:00.000Z");
    const plan = planRegisterLegalVersion({
      existing: [
        {
          id: "prev-1",
          document_type: "terminos",
          language: "es",
          version: "2026-07",
          vigente_hasta: null,
        },
      ],
      documentType: "terminos",
      language: "es",
      version: "2026-08",
      body: "Texto de términos v2026-08",
      now,
    });

    expect(plan.insert.sha256).toBe(sha256Hex("Texto de términos v2026-08"));
    expect(plan.insert.version).toBe("2026-08");
    expect(plan.insert.vigente_hasta).toBeNull();
    expect(plan.closePreviousId).toBe("prev-1");
    expect(plan.closePreviousUntil).toBe(now.toISOString());
  });

  it("rechaza duplicar la misma versión", () => {
    expect(() =>
      planRegisterLegalVersion({
        existing: [
          {
            id: "x",
            document_type: "privacidad",
            language: "en",
            version: "2026-08",
            vigente_hasta: null,
          },
        ],
        documentType: "privacidad",
        language: "en",
        version: "2026-08",
        body: "Privacy text",
      }),
    ).toThrow(/ya existe/);
  });
});

describe("ProfileAvatar helpers", () => {
  it("iniciales y src usable", () => {
    expect(getProfileInitials("Ana", "Pérez")).toBe("AP");
    expect(isUsableProfilePhotoSrc("")).toBe(false);
    expect(isUsableProfilePhotoSrc(null)).toBe(false);
    expect(isUsableProfilePhotoSrc("https://cdn.example/a.jpg")).toBe(true);
  });
});

describe("lang en reportar-incidencia / reportar-problema", () => {
  it("las rutas pasan lang a registrarIncidenciaReserva", () => {
    const incidencia = readFileSync(
      join(process.cwd(), "app/api/bookings/reportar-incidencia/route.js"),
      "utf8",
    );
    const problema = readFileSync(
      join(process.cwd(), "app/api/bookings/reportar-problema/route.js"),
      "utf8",
    );
    expect(incidencia).toMatch(/const lang = body\?\.lang === "en" \? "en" : "es"/);
    expect(incidencia).toMatch(/lang,/);
    expect(problema).toMatch(/const lang = body\?\.lang === "en" \? "en" : "es"/);
    expect(problema).toMatch(/lang,/);

    const form = readFileSync(
      join(process.cwd(), "app/components/ReportarIncidenciaForm.js"),
      "utf8",
    );
    expect(form).toMatch(/lang,/);

    const confirmar = readFileSync(
      join(
        process.cwd(),
        "app/[lang]/confirmar-servicio/[bookingId]/page.js",
      ),
      "utf8",
    );
    expect(confirmar).toMatch(/lang,/);
  });
});
