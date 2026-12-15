import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("server-only", () => ({}));

vi.mock("@/app/lib/send-platform-email", () => ({
  sendPlatformEmail: vi.fn(async () => ({ ok: true, status: 200 })),
}));

vi.mock("@/app/lib/email-sequence-recipients", () => ({
  isExcludedFromUserEmailSequences: vi.fn(() => false),
}));

vi.mock("@/app/lib/delete-account-storage", () => ({
  deleteUserSensitiveStorage: vi.fn(async () => {}),
  extractMediaStoragePath: () => null,
}));

vi.mock("@/app/lib/delete-account-active-bookings", () => ({
  countActiveBookingsBlockingDelete: vi.fn(async () => 0),
}));

import { deleteUserSensitiveStorage } from "@/app/lib/delete-account-storage";
import { countActiveBookingsBlockingDelete } from "@/app/lib/delete-account-active-bookings";
import { executeAccountAnonymizationAndBan } from "@/app/lib/delete-account-execute";
import {
  bookingCountsAsPaid,
  computeConservarHasta,
  isArchivoFiscalExpired,
  normalizeArchivoFiscalMotivo,
  shouldCreateArchivoFiscal,
} from "@/app/lib/archivo-fiscal";
import {
  assertRetentionSafe,
  RETENTION,
  RETENTION_PROPOSED,
  RETENTION_UNTOUCHABLE_TABLES,
} from "@/app/lib/retention-policy";
import { jobArchivoFiscal } from "@/app/lib/cron/retention-jobs";

const MIGRATION = readFileSync(
  join(
    process.cwd(),
    "supabase/migrations/20261214180000_archivo_fiscal_anonimizacion.sql",
  ),
  "utf8",
);

const MIGRATION_CREDITO = readFileSync(
  join(
    process.cwd(),
    "supabase/migrations/20261215140100_archivo_fiscal_credito.sql",
  ),
  "utf8",
);

const BASELINE = readFileSync(
  join(
    process.cwd(),
    "supabase/migrations/20261213240000_referidos_caducidad.sql",
  ),
  "utf8",
);

describe("archivo-fiscal helpers", () => {
  it("solo archiva si hubo dinero (stripe, reserva o ledger crédito)", () => {
    expect(shouldCreateArchivoFiscal({})).toBe(false);
    expect(shouldCreateArchivoFiscal({ hadPaidBooking: false })).toBe(false);
    expect(
      shouldCreateArchivoFiscal({ stripe_account_id: "acct_1", hadPaidBooking: false }),
    ).toBe(true);
    expect(shouldCreateArchivoFiscal({ hadPaidBooking: true })).toBe(true);
    expect(shouldCreateArchivoFiscal({ hadCreditoLedger: true })).toBe(true);
  });

  it("bookingCountsAsPaid según payment_intent / liberado / importe / solo crédito", () => {
    expect(bookingCountsAsPaid({})).toBe(false);
    expect(bookingCountsAsPaid({ payment_intent_id: "pi_1" })).toBe(true);
    expect(
      bookingCountsAsPaid({ pago_liberado_at: "2024-01-01T00:00:00Z" }),
    ).toBe(true);
    expect(bookingCountsAsPaid({ importe_transferido: 10 })).toBe(true);
    expect(bookingCountsAsPaid({ importe_transferido: 0 })).toBe(false);
    expect(
      bookingCountsAsPaid({
        precio_total: 50,
        credito_aplicado: 50,
        estado: "completada",
      }),
    ).toBe(true);
    expect(
      bookingCountsAsPaid({
        precio_total: 50,
        estado: "cancelada",
        credito_aplicado: 0,
      }),
    ).toBe(false);
  });

  it("motivo normalizado e idempotencia de conservar_hasta", () => {
    expect(normalizeArchivoFiscalMotivo("inactividad")).toBe("inactividad");
    expect(normalizeArchivoFiscalMotivo("otro")).toBe("borrado_usuario");
    expect(computeConservarHasta("2024-06-15T12:00:00.000Z")).toBe("2031-06-15");
  });

  it("purge solo si conservar_hasta < hoy", () => {
    expect(
      isArchivoFiscalExpired(
        { conservar_hasta: "2020-01-01" },
        new Date("2026-12-14T12:00:00Z"),
      ),
    ).toBe(true);
    expect(
      isArchivoFiscalExpired(
        { conservar_hasta: "2030-01-01" },
        new Date("2026-12-14T12:00:00Z"),
      ),
    ).toBe(false);
  });
});

describe("migración SQL archivo_fiscal + delete_account_anonymize", () => {
  it("parte de la versión vigente (referido_cupos + user_card_fingerprints)", () => {
    expect(BASELINE).toMatch(/DELETE FROM public\.user_card_fingerprints/);
    expect(BASELINE).toMatch(/DELETE FROM public\.referido_cupos/);
    expect(MIGRATION).toMatch(/DELETE FROM public\.user_card_fingerprints/);
    expect(MIGRATION).toMatch(/DELETE FROM public\.referido_cupos/);
  });

  it("crea archivo_fiscal con RLS y sin GRANT a authenticated", () => {
    expect(MIGRATION).toMatch(/CREATE TABLE IF NOT EXISTS public\.archivo_fiscal/);
    expect(MIGRATION).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(MIGRATION).toMatch(
      /REVOKE ALL ON TABLE public\.archivo_fiscal FROM anon, authenticated/,
    );
    expect(MIGRATION).toMatch(
      /GRANT ALL ON TABLE public\.archivo_fiscal TO service_role/,
    );
    expect(MIGRATION).toMatch(/UNIQUE \(user_id\)/);
    expect(MIGRATION).toMatch(/borrado_usuario/);
    expect(MIGRATION).toMatch(/inactividad/);
    expect(MIGRATION).toMatch(/INTERVAL '7 years'/);
  });

  it("inserta archivo_fiscal ANTES de anular el perfil", () => {
    const insertIdx = MIGRATION.indexOf("INSERT INTO public.archivo_fiscal");
    const updateProfilesIdx = MIGRATION.indexOf("UPDATE public.profiles");
    expect(insertIdx).toBeGreaterThan(-1);
    expect(updateProfilesIdx).toBeGreaterThan(insertIdx);
  });

  it("no archiva sin dinero; idempotente con ON CONFLICT", () => {
    expect(MIGRATION).toMatch(/v_had_money/);
    expect(MIGRATION).toMatch(/ON CONFLICT \(user_id\) DO NOTHING/);
    expect(MIGRATION).toMatch(/payment_intent_id/);
    expect(MIGRATION).toMatch(/stripe_account_id/);
  });

  it("migración crédito: archiva solo-crédito y ledgers; sin sobrecarga uuid", () => {
    expect(MIGRATION_CREDITO).toMatch(/precio_total/);
    expect(MIGRATION_CREDITO).toMatch(/credito_aplicado/);
    expect(MIGRATION_CREDITO).toMatch(/credito_debitos/);
    expect(MIGRATION_CREDITO).toMatch(/credito_abonos/);
    expect(MIGRATION_CREDITO).toMatch(
      /CREATE OR REPLACE FUNCTION public\.delete_account_anonymize\(\s*p_user_id uuid,\s*p_motivo text DEFAULT 'borrado_usuario'\s*\)/,
    );
    expect(MIGRATION_CREDITO).toMatch(
      /DROP FUNCTION IF EXISTS public\.delete_account_anonymize\(uuid\);/,
    );
    expect(MIGRATION_CREDITO).toMatch(/cancelada_garantia/);
  });

  it("limpia nombre_comercial, nif_cif y foto_url del perfil", () => {
    expect(MIGRATION).toMatch(/nombre_comercial = NULL/);
    expect(MIGRATION).toMatch(/nif_cif = NULL/);
    expect(MIGRATION).toMatch(/foto_url = NULL/);
    expect(MIGRATION).not.toMatch(/documentos_completos/);
  });

  it("oculta anuncios y limpia título/descripcion/fotos/service_contact", () => {
    expect(MIGRATION).toMatch(/disponible = false/);
    expect(MIGRATION).toMatch(/titulo = '\[anuncio eliminado\]'/);
    expect(MIGRATION).toMatch(/descripcion = NULL/);
    expect(MIGRATION).toMatch(/fotos = '\[\]'::jsonb/);
    expect(MIGRATION).toMatch(/service_contact/);
  });

  it("no modifica tablas intocables (ledgers, cancelaciones, penalizaciones, consents filas)", () => {
    for (const table of [
      "credito_debitos",
      "credito_abonos",
      "sin_comision_claims",
      "proveedor_penalizaciones",
      "cancelaciones",
    ]) {
      expect(MIGRATION).not.toMatch(
        new RegExp(`(DELETE|UPDATE|TRUNCATE)\\s+(FROM\\s+)?public\\.${table}`),
      );
    }
    // user_consents: solo IP, no DELETE
    expect(MIGRATION).toMatch(
      /UPDATE public\.user_consents\s+SET\s+ip_address = NULL/,
    );
    expect(MIGRATION).not.toMatch(/DELETE FROM public\.user_consents/);
    // bookings: solo PII embebida, no importes
    expect(MIGRATION).not.toMatch(/precio_total\s*=/);
    expect(MIGRATION).not.toMatch(/importe_transferido\s*=/);
    expect(MIGRATION).not.toMatch(/payment_intent_id\s*=\s*NULL/);
  });

  it("no cambia FKs (RESTRICT / DROP CONSTRAINT CASCADE)", () => {
    expect(MIGRATION).not.toMatch(/ON DELETE CASCADE/);
    expect(MIGRATION).not.toMatch(/DROP CONSTRAINT/);
    expect(MIGRATION).not.toMatch(/ALTER TABLE.*FOREIGN KEY/i);
  });
});

describe("executeAccountAnonymizationAndBan → misma RPC con motivo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    countActiveBookingsBlockingDelete.mockResolvedValue(0);
    deleteUserSensitiveStorage.mockResolvedValue(undefined);
  });

  function makeAdmin(rpcImpl) {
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
      rpc: vi.fn(rpcImpl),
      auth: {
        admin: {
          getUserById: vi.fn(async () => ({ data: { user: {} } })),
          updateUserById: vi.fn(async () => ({ error: null })),
          signOut: vi.fn(async () => ({ error: null })),
        },
      },
    };
  }

  it("borrado de usuario pasa p_motivo=borrado_usuario", async () => {
    const admin = makeAdmin(async () => ({
      data: { ok: true, archivado: true },
      error: null,
    }));
    await executeAccountAnonymizationAndBan(admin, "u1", {
      skipFinancialBlocks: true,
    });
    expect(admin.rpc).toHaveBeenCalledWith("delete_account_anonymize", {
      p_user_id: "u1",
      p_motivo: "borrado_usuario",
    });
  });

  it("anonimización por inactividad archiva igual (mismo RPC, motivo inactividad)", async () => {
    const admin = makeAdmin(async () => ({
      data: { ok: true, archivado: true, motivo: "inactividad" },
      error: null,
    }));
    await executeAccountAnonymizationAndBan(admin, "u2", {
      motivo: "inactividad",
      skipFinancialBlocks: true,
    });
    expect(admin.rpc).toHaveBeenCalledWith("delete_account_anonymize", {
      p_user_id: "u2",
      p_motivo: "inactividad",
    });
  });
});

describe("jobArchivoFiscal + intocables", () => {
  it("RETENTION.ARCHIVO_FISCAL_DAYS sigue null (job skipped)", async () => {
    expect(RETENTION.ARCHIVO_FISCAL_DAYS).toBeNull();
    expect(RETENTION_PROPOSED.ARCHIVO_FISCAL_DAYS).toBe(2555);
    const admin = { from: vi.fn() };
    const result = await jobArchivoFiscal(admin, true);
    expect(result.status).toBe("skipped");
    expect(admin.from).not.toHaveBeenCalled();
  });

  it("assertRetentionSafe sigue protegiendo tablas intocables", () => {
    for (const t of RETENTION_UNTOUCHABLE_TABLES) {
      expect(() => assertRetentionSafe([t])).toThrow(/intocable/);
    }
    expect(() => assertRetentionSafe(["archivo_fiscal"])).not.toThrow();
  });

  it("con plazo activado, borra por conservar_hasta < hoy", async () => {
    const prev = RETENTION.ARCHIVO_FISCAL_DAYS;
    RETENTION.ARCHIVO_FISCAL_DAYS = 2555;
    try {
      const delIn = vi.fn(async () => ({ error: null }));
      const admin = {
        from: vi.fn((table) => {
          expect(table).toBe("archivo_fiscal");
          const chain = {
            select: vi.fn(() => chain),
            lt: vi.fn(() => chain),
            order: vi.fn(() => chain),
            limit: vi.fn(async () => ({
              data: [
                {
                  id: "af1",
                  user_id: "u1",
                  conservar_hasta: "2020-01-01",
                  motivo: "borrado_usuario",
                },
              ],
              error: null,
            })),
            delete: vi.fn(() => ({ in: delIn })),
          };
          return chain;
        }),
      };
      const result = await jobArchivoFiscal(admin, false);
      expect(result.affected).toBe(1);
      expect(delIn).toHaveBeenCalledWith("id", ["af1"]);
    } finally {
      RETENTION.ARCHIVO_FISCAL_DAYS = prev;
    }
  });
});
