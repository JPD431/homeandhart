/**
 * Validación pura del payload POST /api/cookie-consent.
 */

import { addMonthsUtc } from "@/app/lib/conservacion";
import { COOKIE_CONSENT_MAX_MONTHS } from "@/app/lib/cookie-notice";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isUuid(value) {
  return typeof value === "string" && UUID_RE.test(value.trim());
}

/**
 * @param {unknown} body
 * @param {{ now?: Date }} [opts]
 * @returns {{
 *   ok: true,
 *   value: {
 *     visitor_id: string,
 *     version: string,
 *     analitica: boolean,
 *     publicidad: boolean,
 *     decided_at: string,
 *   },
 * } | { ok: false, error: string, code: string }}
 */
export function validateCookieConsentPayload(body, opts = {}) {
  const now = opts.now ? new Date(opts.now) : new Date();
  if (!Number.isFinite(now.getTime())) {
    return { ok: false, error: "now inválido", code: "invalid_now" };
  }

  if (!body || typeof body !== "object") {
    return { ok: false, error: "Body inválido", code: "invalid_body" };
  }

  const visitorId = body.visitor_id ?? body.visitorId;
  if (!isUuid(visitorId)) {
    return {
      ok: false,
      error: "visitor_id inválido",
      code: "invalid_visitor_id",
    };
  }

  const version =
    typeof body.version === "string" ? body.version.trim() : "";
  if (!version || version.length > 64) {
    return { ok: false, error: "version inválida", code: "invalid_version" };
  }

  if (typeof body.analitica !== "boolean") {
    return {
      ok: false,
      error: "analitica debe ser boolean",
      code: "invalid_analitica",
    };
  }
  if (typeof body.publicidad !== "boolean") {
    return {
      ok: false,
      error: "publicidad debe ser boolean",
      code: "invalid_publicidad",
    };
  }

  const decidedRaw = body.decided_at ?? body.decidedAt;
  if (typeof decidedRaw !== "string" || !decidedRaw.trim()) {
    return {
      ok: false,
      error: "decided_at inválido",
      code: "invalid_decided_at",
    };
  }
  const decidedAt = new Date(decidedRaw);
  if (!Number.isFinite(decidedAt.getTime())) {
    return {
      ok: false,
      error: "decided_at no es una fecha ISO válida",
      code: "invalid_decided_at",
    };
  }

  // Tolerancia 1 s frente a desfase de reloj
  if (decidedAt.getTime() > now.getTime() + 1000) {
    return {
      ok: false,
      error: "decided_at no puede ser futuro",
      code: "decided_at_future",
    };
  }

  // Misma ventana que la validez local de la elección (24 meses)
  const expiresAt = addMonthsUtc(decidedAt, COOKIE_CONSENT_MAX_MONTHS);
  if (now.getTime() > expiresAt.getTime()) {
    return {
      ok: false,
      error: "decided_at demasiado antiguo",
      code: "decided_at_stale",
    };
  }

  return {
    ok: true,
    value: {
      visitor_id: String(visitorId).trim().toLowerCase(),
      version,
      analitica: body.analitica,
      publicidad: body.publicidad,
      decided_at: decidedAt.toISOString(),
    },
  };
}
