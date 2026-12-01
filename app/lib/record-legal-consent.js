import "server-only";
import {
  LEGAL_DOCS_VERSION,
  PRIVACY_VERSION,
  TERMS_VERSION,
} from "@/app/lib/legal-versions";
import {
  buildRegistrationConsentRows,
  normalizeRegistrationConsents,
} from "@/app/lib/registration-consents";

/**
 * Persiste aceptación vigente de términos + privacidad (profiles + histórico).
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {string} userId
 * @param {{
 *   source?: "registro" | "reaceptacion" | "api",
 *   ipAddress?: string | null,
 *   consents?: Record<string, unknown>,
 *   role?: string,
 *   tipo_proveedor?: string | null,
 *   nif_cif?: string | null,
 * }} [opts]
 */
export async function recordLegalConsent(admin, userId, opts = {}) {
  const source = opts.source || "api";
  const now = new Date().toISOString();
  const ip =
    typeof opts.ipAddress === "string" && opts.ipAddress.trim()
      ? opts.ipAddress.trim().slice(0, 128)
      : null;

  /** @type {Record<string, unknown>} */
  const profileUpdate = {
    acepto_terminos_at: now,
    terminos_version: TERMS_VERSION,
    acepto_privacidad_at: now,
    privacidad_version: PRIVACY_VERSION,
  };
  if (opts.role === "proveedor") {
    if (opts.tipo_proveedor) profileUpdate.tipo_proveedor = opts.tipo_proveedor;
    profileUpdate.nif_cif = opts.nif_cif || null;
  }

  const { error: profileError } = await admin
    .from("profiles")
    .update(profileUpdate)
    .eq("id", userId);

  if (profileError) {
    throw new Error(profileError.message || "No se pudo guardar el consentimiento");
  }

  const fromRegistration = opts.consents
    ? buildRegistrationConsentRows(
        userId,
        normalizeRegistrationConsents(opts.consents),
        { source, ipAddress: ip, acceptedAt: now, role: opts.role },
      )
    : null;

  const rows =
    fromRegistration && fromRegistration.length > 0
      ? fromRegistration
      : [
          {
            user_id: userId,
            document_type: "terminos",
            document_version: TERMS_VERSION,
            accepted_at: now,
            source,
            ip_address: ip,
          },
          {
            user_id: userId,
            document_type: "privacidad",
            document_version: PRIVACY_VERSION,
            accepted_at: now,
            source,
            ip_address: ip,
          },
        ];

  // Asegura versión alineada a LEGAL_DOCS_VERSION en reaceptación mínima.
  for (const row of rows) {
    if (!row.document_version) row.document_version = LEGAL_DOCS_VERSION;
  }

  const { error: consentsError } = await admin.from("user_consents").insert(rows);
  if (consentsError) {
    throw new Error(
      consentsError.message || "No se pudo registrar el histórico de consentimiento",
    );
  }

  return {
    acepto_terminos_at: now,
    terminos_version: TERMS_VERSION,
    acepto_privacidad_at: now,
    privacidad_version: PRIVACY_VERSION,
  };
}

/**
 * ¿El perfil tiene aceptación vigente de ambas versiones actuales?
 */
export function hasCurrentLegalConsent(profile) {
  if (!profile) return false;
  return (
    Boolean(profile.acepto_terminos_at) &&
    profile.terminos_version === TERMS_VERSION &&
    Boolean(profile.acepto_privacidad_at) &&
    profile.privacidad_version === PRIVACY_VERSION
  );
}
