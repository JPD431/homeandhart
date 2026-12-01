import { LEGAL_DOCS_VERSION } from "@/app/lib/legal-versions";
import { getServiceStartDateTime } from "@/app/lib/cancelacion-politica";
import { isTruthyConsent } from "@/app/lib/registration-consents";

export const CHECKOUT_CONSENT_TYPES = {
  revisionPrecioPago: "revision_precio_pago",
  intermediacionInmediata: "intermediacion_inmediata",
  desistimientoInicioAnticipado: "desistimiento_inicio_anticipado",
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const WITHDRAWAL_DAYS = 14;

/**
 * ¿Hace falta la casilla de desistimiento para este servicio?
 * Cuidado (niños/mascotas) + proveedor profesional + inicio en < 14 días.
 * @param {{
 *   vertical?: string | null,
 *   tipoProveedor?: string | null,
 *   fechaInicio?: string | null,
 *   hora?: string | null,
 *   now?: Date,
 * }} input
 */
export function needsWithdrawalConsent(input = {}) {
  const vertical = input.vertical;
  const tipo = input.tipoProveedor;
  if (tipo !== "profesional") return false;
  if (vertical !== "ninos" && vertical !== "mascotas") return false;

  const start = getServiceStartDateTime(
    vertical,
    input.fechaInicio,
    input.hora || null,
  );
  if (!start || Number.isNaN(start.getTime())) return false;

  const now = input.now instanceof Date ? input.now : new Date();
  const daysUntil = (start.getTime() - now.getTime()) / MS_PER_DAY;
  return daysUntil < WITHDRAWAL_DAYS;
}

/**
 * @param {Array<{
 *   vertical?: string | null,
 *   tipoProveedor?: string | null,
 *   fechaInicio?: string | null,
 *   hora?: string | null,
 * }>} services
 * @param {Date} [now]
 */
export function bundleNeedsWithdrawalConsent(services = [], now = new Date()) {
  return services.some((svc) =>
    needsWithdrawalConsent({ ...svc, now }),
  );
}

/**
 * @param {Record<string, unknown>} body
 * @param {{ requireWithdrawal?: boolean }} [opts]
 * @returns {{ ok: true, consents: object } | { ok: false, error: string, missing: string[] }}
 */
export function validateCheckoutConsents(body = {}, opts = {}) {
  const requireWithdrawal = opts.requireWithdrawal === true;
  const missing = [];

  if (!isTruthyConsent(body.revision_precio_pago)) {
    missing.push("revision_precio_pago");
  }
  if (!isTruthyConsent(body.intermediacion_inmediata)) {
    missing.push("intermediacion_inmediata");
  }
  if (requireWithdrawal && !isTruthyConsent(body.desistimiento_inicio_anticipado)) {
    missing.push("desistimiento_inicio_anticipado");
  }

  if (missing.length > 0) {
    return {
      ok: false,
      missing,
      error:
        "Debes marcar las casillas obligatorias antes de pagar y reservar.",
    };
  }

  return {
    ok: true,
    consents: {
      revision_precio_pago: true,
      intermediacion_inmediata: true,
      desistimiento_inicio_anticipado: requireWithdrawal
        ? true
        : isTruthyConsent(body.desistimiento_inicio_anticipado),
    },
  };
}

/**
 * @param {string} userId
 * @param {{
 *   revision_precio_pago: boolean,
 *   intermediacion_inmediata: boolean,
 *   desistimiento_inicio_anticipado: boolean,
 * }} consents
 * @param {{
 *   requireWithdrawal?: boolean,
 *   ipAddress?: string | null,
 *   acceptedAt?: string,
 *   source?: string,
 * }} [opts]
 */
export function buildCheckoutConsentRows(userId, consents, opts = {}) {
  const source = opts.source || "api";
  const acceptedAt = opts.acceptedAt || new Date().toISOString();
  const ip =
    typeof opts.ipAddress === "string" && opts.ipAddress.trim()
      ? opts.ipAddress.trim().slice(0, 128)
      : null;
  const version = LEGAL_DOCS_VERSION;
  const requireWithdrawal = opts.requireWithdrawal === true;

  /** @type {Array<Record<string, unknown>>} */
  const rows = [];

  function push(documentType, accepted) {
    if (!accepted) return;
    rows.push({
      user_id: userId,
      document_type: documentType,
      document_version: version,
      accepted_at: acceptedAt,
      source,
      ip_address: ip,
    });
  }

  push(
    CHECKOUT_CONSENT_TYPES.revisionPrecioPago,
    consents.revision_precio_pago === true,
  );
  push(
    CHECKOUT_CONSENT_TYPES.intermediacionInmediata,
    consents.intermediacion_inmediata === true,
  );
  if (requireWithdrawal) {
    push(
      CHECKOUT_CONSENT_TYPES.desistimientoInicioAnticipado,
      consents.desistimiento_inicio_anticipado === true,
    );
  }

  return rows;
}

/**
 * ¿Todas las casillas visibles están marcadas?
 */
export function checkoutConsentsReady(state, requireWithdrawal) {
  if (!state?.revisionPrecioPago || !state?.intermediacionInmediata) {
    return false;
  }
  if (requireWithdrawal && !state?.desistimientoInicioAnticipado) {
    return false;
  }
  return true;
}

/**
 * Payload de casillas para APIs (snake_case).
 * @param {{
 *   revisionPrecioPago?: boolean,
 *   intermediacionInmediata?: boolean,
 *   desistimientoInicioAnticipado?: boolean,
 * }} state
 */
export function checkoutConsentsPayload(state = {}) {
  return {
    revision_precio_pago: state.revisionPrecioPago === true,
    intermediacion_inmediata: state.intermediacionInmediata === true,
    desistimiento_inicio_anticipado:
      state.desistimientoInicioAnticipado === true,
  };
}

/**
 * Calcula si hace falta desistimiento a partir de filas de servicio + fechas.
 * @param {Array<{
 *   vertical?: string | null,
 *   tipo_proveedor?: string | null,
 *   fecha_inicio?: string | null,
 *   hora?: string | null,
 * }>} rows
 * @param {Date} [now]
 */
export function servicesNeedWithdrawalConsent(rows = [], now = new Date()) {
  return rows.some((row) =>
    needsWithdrawalConsent({
      vertical: row.vertical,
      tipoProveedor: row.tipo_proveedor,
      fechaInicio: row.fecha_inicio,
      hora: row.hora,
      now,
    }),
  );
}

/**
 * Carga vertical + tipo_proveedor y decide si el desistimiento es obligatorio.
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {Array<{ service_id: string, fecha_inicio?: string | null, hora?: string | null }>} contexts
 */
export async function resolveCheckoutWithdrawalRequired(admin, contexts = []) {
  const list = Array.isArray(contexts) ? contexts : [];
  const serviceIds = [
    ...new Set(
      list
        .map((c) => c?.service_id)
        .filter((id) => typeof id === "string" && id.length > 0),
    ),
  ];

  if (serviceIds.length === 0) {
    return { ok: false, error: "Faltan servicios para validar el consentimiento." };
  }

  const { data: services, error: servicesError } = await admin
    .from("services")
    .select("id, vertical, proveedor_id")
    .in("id", serviceIds);

  if (servicesError) {
    return { ok: false, error: servicesError.message };
  }
  if (!services || services.length !== serviceIds.length) {
    return { ok: false, error: "Algunos servicios no existen." };
  }

  const providerIds = [
    ...new Set(services.map((s) => s.proveedor_id).filter(Boolean)),
  ];
  /** @type {Record<string, string | null>} */
  const tipoByProvider = {};
  if (providerIds.length > 0) {
    const { data: profiles, error: profilesError } = await admin
      .from("profiles")
      .select("id, tipo_proveedor")
      .in("id", providerIds);
    if (profilesError) {
      return { ok: false, error: profilesError.message };
    }
    for (const p of profiles || []) {
      tipoByProvider[p.id] =
        p.tipo_proveedor === "particular" || p.tipo_proveedor === "profesional"
          ? p.tipo_proveedor
          : null;
    }
  }

  const byId = new Map(services.map((s) => [s.id, s]));
  const rows = list.map((ctx) => {
    const svc = byId.get(ctx.service_id);
    return {
      vertical: svc?.vertical,
      tipo_proveedor: tipoByProvider[svc?.proveedor_id] ?? null,
      fecha_inicio: ctx.fecha_inicio || null,
      hora: ctx.hora || null,
    };
  });

  return {
    ok: true,
    requireWithdrawal: servicesNeedWithdrawalConsent(rows),
    rows,
  };
}

/**
 * Valida casillas de checkout y, si ok, inserta en user_consents (source api).
 * Nota: user_consents no tiene booking_id hoy; no se vincula a la reserva.
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {{
 *   userId: string,
 *   body: Record<string, unknown>,
 *   contexts: Array<{ service_id: string, fecha_inicio?: string | null, hora?: string | null }>,
 *   ipAddress?: string | null,
 * }} args
 */
export async function validateAndRecordCheckoutConsents(admin, args) {
  const resolved = await resolveCheckoutWithdrawalRequired(
    admin,
    args.contexts,
  );
  if (!resolved.ok) {
    return { ok: false, status: 400, error: resolved.error };
  }

  const consentBody =
    args.body?.checkout_consents &&
    typeof args.body.checkout_consents === "object"
      ? args.body.checkout_consents
      : args.body;

  const validated = validateCheckoutConsents(consentBody, {
    requireWithdrawal: resolved.requireWithdrawal,
  });
  if (!validated.ok) {
    return {
      ok: false,
      status: 400,
      error: validated.error,
      missing: validated.missing,
      code: "checkout_consents_required",
    };
  }

  const rows = buildCheckoutConsentRows(args.userId, validated.consents, {
    requireWithdrawal: resolved.requireWithdrawal,
    ipAddress: args.ipAddress ?? null,
    source: "api",
  });

  if (rows.length === 0) {
    return {
      ok: false,
      status: 400,
      error: "Faltan aceptaciones de checkout.",
      code: "checkout_consents_required",
    };
  }

  const { error: insertError } = await admin.from("user_consents").insert(rows);
  if (insertError) {
    return {
      ok: false,
      status: 500,
      error:
        insertError.message ||
        "No se pudieron guardar las aceptaciones del checkout.",
      code: "checkout_consents_insert_failed",
    };
  }

  return {
    ok: true,
    requireWithdrawal: resolved.requireWithdrawal,
    consents: validated.consents,
  };
}
