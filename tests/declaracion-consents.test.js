import { beforeEach, describe, expect, it, vi } from "vitest";
import { LEGAL_DOCS_VERSION } from "@/app/lib/legal-versions";
import {
  DECLARACION_CONSENT_TYPES,
  buildDeclaracionConsentRow,
  validateAndRecordDeclaracionConsent,
  validateDeclaracionConsent,
} from "@/app/lib/declaracion-consents";

describe("validateDeclaracionConsent", () => {
  it("sin casilla: no válido", () => {
    const r = validateDeclaracionConsent(
      false,
      DECLARACION_CONSENT_TYPES.incidencia,
    );
    expect(r.ok).toBe(false);
    expect(r.code).toBe("declaracion_required");
    expect(r.missing).toContain("declaracion_incidencia");
  });

  it("con casilla: válido", () => {
    expect(
      validateDeclaracionConsent(true, DECLARACION_CONSENT_TYPES.reporte).ok,
    ).toBe(true);
  });

  it("dni_consentimiento es un tipo declarado", () => {
    expect(DECLARACION_CONSENT_TYPES.dni).toBe("dni_consentimiento");
  });
});

describe("buildDeclaracionConsentRow", () => {
  it("incluye user_id, versión, IP y booking_id", () => {
    const row = buildDeclaracionConsentRow(
      "user-1",
      DECLARACION_CONSENT_TYPES.resena,
      {
        ipAddress: "1.2.3.4",
        bookingId: "booking-9",
        acceptedAt: "2026-06-01T12:00:00.000Z",
      },
    );
    expect(row).toEqual({
      user_id: "user-1",
      document_type: "declaracion_resena",
      document_version: LEGAL_DOCS_VERSION,
      accepted_at: "2026-06-01T12:00:00.000Z",
      source: "api",
      ip_address: "1.2.3.4",
      booking_id: "booking-9",
    });
  });
});

describe("validateAndRecordDeclaracionConsent", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("sin casilla: no inserta", async () => {
    const insert = vi.fn();
    const admin = { from: vi.fn(() => ({ insert })) };

    const result = await validateAndRecordDeclaracionConsent(admin, {
      userId: "u1",
      documentType: DECLARACION_CONSENT_TYPES.incidencia,
      declared: false,
      bookingId: "b1",
    });

    expect(result.ok).toBe(false);
    expect(result.status).toBe(400);
    expect(insert).not.toHaveBeenCalled();
  });

  it("con casilla: guarda el consentimiento", async () => {
    const insert = vi.fn(async () => ({ error: null }));
    const admin = { from: vi.fn(() => ({ insert })) };

    const result = await validateAndRecordDeclaracionConsent(admin, {
      userId: "u1",
      documentType: DECLARACION_CONSENT_TYPES.reporte,
      declared: true,
      bookingId: "b2",
      ipAddress: "10.0.0.1",
    });

    expect(result.ok).toBe(true);
    expect(admin.from).toHaveBeenCalledWith("user_consents");
    expect(insert).toHaveBeenCalledTimes(1);
    const row = insert.mock.calls[0][0];
    expect(row.document_type).toBe("declaracion_reporte");
    expect(row.user_id).toBe("u1");
    expect(row.booking_id).toBe("b2");
    expect(row.ip_address).toBe("10.0.0.1");
    expect(row.document_version).toBe(LEGAL_DOCS_VERSION);
  });
});
