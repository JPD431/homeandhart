import { LEGAL_DOCS_VERSION } from "@/app/lib/legal-versions";
import { isTruthyConsent } from "@/app/lib/registration-consents";

/** Tipos nuevos en user_consents.document_type */
export const DECLARACION_CONSENT_TYPES = Object.freeze({
  incidencia: "declaracion_incidencia",
  reporte: "declaracion_reporte",
  resena: "declaracion_resena",
  dni: "dni_consentimiento",
});

export const DECLARACION_BODY_KEYS = Object.freeze({
  incidencia: "declaracion_incidencia",
  reporte: "declaracion_reporte",
  resena: "declaracion_resena",
  dni: "dni_consentimiento",
});

/**
 * @param {unknown} value
 * @param {string} documentType
 * @returns {{ ok: true } | { ok: false, error: string, code: string, missing: string[] }}
 */
export function validateDeclaracionConsent(value, documentType) {
  if (isTruthyConsent(value)) {
    return { ok: true };
  }
  return {
    ok: false,
    code: "declaracion_required",
    missing: [documentType],
    error: "Debes marcar la declaración obligatoria antes de enviar.",
  };
}

/**
 * @param {string} userId
 * @param {string} documentType
 * @param {{
 *   ipAddress?: string | null,
 *   acceptedAt?: string,
 *   source?: string,
 *   bookingId?: string | null,
 * }} [opts]
 */
export function buildDeclaracionConsentRow(userId, documentType, opts = {}) {
  const ip =
    typeof opts.ipAddress === "string" && opts.ipAddress.trim()
      ? opts.ipAddress.trim().slice(0, 128)
      : null;
  const bookingId =
    typeof opts.bookingId === "string" && opts.bookingId.trim()
      ? opts.bookingId.trim()
      : null;

  /** @type {Record<string, unknown>} */
  const row = {
    user_id: userId,
    document_type: documentType,
    document_version: LEGAL_DOCS_VERSION,
    accepted_at: opts.acceptedAt || new Date().toISOString(),
    source: opts.source || "api",
    ip_address: ip,
  };
  if (bookingId) row.booking_id = bookingId;
  return row;
}

/**
 * Valida casilla + inserta en user_consents.
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {{
 *   userId: string,
 *   documentType: string,
 *   declared: unknown,
 *   bookingId?: string | null,
 *   ipAddress?: string | null,
 *   source?: string,
 * }} args
 */
export async function validateAndRecordDeclaracionConsent(admin, args) {
  const validated = validateDeclaracionConsent(
    args.declared,
    args.documentType,
  );
  if (!validated.ok) {
    return {
      ok: false,
      status: 400,
      error: validated.error,
      code: validated.code,
      missing: validated.missing,
    };
  }

  if (!args.userId) {
    return {
      ok: false,
      status: 400,
      error: "Falta user_id para guardar la declaración.",
      code: "declaracion_user_required",
    };
  }

  const row = buildDeclaracionConsentRow(args.userId, args.documentType, {
    ipAddress: args.ipAddress ?? null,
    bookingId: args.bookingId ?? null,
    source: args.source || "api",
  });

  const { error: insertError } = await admin.from("user_consents").insert(row);
  if (insertError) {
    return {
      ok: false,
      status: 500,
      error:
        insertError.message ||
        "No se pudo guardar la declaración.",
      code: "declaracion_insert_failed",
    };
  }

  return { ok: true, row };
}
