import { LEGAL_DOCS_VERSION } from "@/app/lib/legal-versions";
import { getServiceStartDateTime } from "@/app/lib/cancelacion-politica";
import { isTruthyConsent } from "@/app/lib/registration-consents";

export const CHECKOUT_CONSENT_TYPES = {
  revisionPrecioPago: "revision_precio_pago",
  intermediacionInmediata: "intermediacion_inmediata",
  desistimientoInicioAnticipado: "desistimiento_inicio_anticipado",
  mascotaMicrochipVacunas: "mascota_microchip_vacunas",
  mascotaNoPeligroso: "mascota_no_peligroso",
};

/** Estado UI inicial / reset de casillas de checkout. */
export const EMPTY_CHECKOUT_CONSENTS = Object.freeze({
  revisionPrecioPago: false,
  intermediacionInmediata: false,
  desistimientoInicioAnticipado: false,
  mascotaMicrochipVacunas: false,
  mascotaNoPeligroso: false,
});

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
 * ¿El carrito incluye al menos un servicio de mascotas?
 * @param {Array<{ vertical?: string | null }>} rows
 */
export function servicesNeedMascotasDeclarations(rows = []) {
  return rows.some((row) => row?.vertical === "mascotas");
}

/**
 * @param {Record<string, unknown>} body
 * @param {{ requireWithdrawal?: boolean, requireMascotas?: boolean }} [opts]
 * @returns {{ ok: true, consents: object } | { ok: false, error: string, missing: string[] }}
 */
export function validateCheckoutConsents(body = {}, opts = {}) {
  const requireWithdrawal = opts.requireWithdrawal === true;
  const requireMascotas = opts.requireMascotas === true;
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
  if (requireMascotas && !isTruthyConsent(body.mascota_microchip_vacunas)) {
    missing.push("mascota_microchip_vacunas");
  }
  if (requireMascotas && !isTruthyConsent(body.mascota_no_peligroso)) {
    missing.push("mascota_no_peligroso");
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
      mascota_microchip_vacunas: requireMascotas
        ? true
        : isTruthyConsent(body.mascota_microchip_vacunas),
      mascota_no_peligroso: requireMascotas
        ? true
        : isTruthyConsent(body.mascota_no_peligroso),
    },
  };
}

/**
 * @param {string} userId
 * @param {{
 *   revision_precio_pago: boolean,
 *   intermediacion_inmediata: boolean,
 *   desistimiento_inicio_anticipado: boolean,
 *   mascota_microchip_vacunas?: boolean,
 *   mascota_no_peligroso?: boolean,
 * }} consents
 * @param {{
 *   requireWithdrawal?: boolean,
 *   requireMascotas?: boolean,
 *   ipAddress?: string | null,
 *   acceptedAt?: string,
 *   source?: string,
 *   bookingId?: string | null,
 *   bookingIds?: string[],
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
  const requireMascotas = opts.requireMascotas === true;

  const bookingIds = Array.isArray(opts.bookingIds)
    ? opts.bookingIds.filter((id) => typeof id === "string" && id.length > 0)
    : typeof opts.bookingId === "string" && opts.bookingId.length > 0
      ? [opts.bookingId]
      : [null];

  /** @type {Array<Record<string, unknown>>} */
  const base = [];

  function push(documentType, accepted) {
    if (!accepted) return;
    base.push({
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
  if (requireMascotas) {
    push(
      CHECKOUT_CONSENT_TYPES.mascotaMicrochipVacunas,
      consents.mascota_microchip_vacunas === true,
    );
    push(
      CHECKOUT_CONSENT_TYPES.mascotaNoPeligroso,
      consents.mascota_no_peligroso === true,
    );
  }

  /** @type {Array<Record<string, unknown>>} */
  const rows = [];
  for (const bookingId of bookingIds) {
    for (const row of base) {
      rows.push(
        bookingId
          ? { ...row, booking_id: bookingId }
          : { ...row },
      );
    }
  }

  return rows;
}

/**
 * ¿Todas las casillas visibles están marcadas?
 * @param {Record<string, boolean>} state
 * @param {boolean|{ requireWithdrawal?: boolean, requireMascotas?: boolean }} requireWithdrawalOrOpts
 * @param {boolean} [maybeMascotas]
 */
export function checkoutConsentsReady(
  state,
  requireWithdrawalOrOpts,
  maybeMascotas,
) {
  let requireWithdrawal = false;
  let requireMascotas = false;
  if (
    typeof requireWithdrawalOrOpts === "object" &&
    requireWithdrawalOrOpts !== null
  ) {
    requireWithdrawal = requireWithdrawalOrOpts.requireWithdrawal === true;
    requireMascotas = requireWithdrawalOrOpts.requireMascotas === true;
  } else {
    requireWithdrawal = requireWithdrawalOrOpts === true;
    requireMascotas = maybeMascotas === true;
  }

  if (!state?.revisionPrecioPago || !state?.intermediacionInmediata) {
    return false;
  }
  if (requireWithdrawal && !state?.desistimientoInicioAnticipado) {
    return false;
  }
  if (
    requireMascotas &&
    (!state?.mascotaMicrochipVacunas || !state?.mascotaNoPeligroso)
  ) {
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
 *   mascotaMicrochipVacunas?: boolean,
 *   mascotaNoPeligroso?: boolean,
 * }} state
 */
export function checkoutConsentsPayload(state = {}) {
  return {
    revision_precio_pago: state.revisionPrecioPago === true,
    intermediacion_inmediata: state.intermediacionInmediata === true,
    desistimiento_inicio_anticipado:
      state.desistimientoInicioAnticipado === true,
    mascota_microchip_vacunas: state.mascotaMicrochipVacunas === true,
    mascota_no_peligroso: state.mascotaNoPeligroso === true,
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
    .select("id, vertical, proveedor_id, tipo_proveedor")
    .in("id", serviceIds);

  if (servicesError) {
    return { ok: false, error: servicesError.message };
  }
  if (!services || services.length !== serviceIds.length) {
    return { ok: false, error: "Algunos servicios no existen." };
  }

  const providerIds = [
    ...new Set(
      services
        .filter(
          (s) =>
            s.tipo_proveedor !== "particular" &&
            s.tipo_proveedor !== "profesional",
        )
        .map((s) => s.proveedor_id)
        .filter(Boolean),
    ),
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
    const tipoServicio =
      svc?.tipo_proveedor === "particular" ||
      svc?.tipo_proveedor === "profesional"
        ? svc.tipo_proveedor
        : null;
    return {
      vertical: svc?.vertical,
      tipo_proveedor:
        tipoServicio ?? tipoByProvider[svc?.proveedor_id] ?? null,
      fecha_inicio: ctx.fecha_inicio || null,
      hora: ctx.hora || null,
    };
  });

  return {
    ok: true,
    requireWithdrawal: servicesNeedWithdrawalConsent(rows),
    requireMascotas: servicesNeedMascotasDeclarations(rows),
    rows,
  };
}

/**
 * Solo valida casillas de checkout (sin insertar). Usar antes de cobrar/crear.
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {{
 *   body: Record<string, unknown>,
 *   contexts: Array<{ service_id: string, fecha_inicio?: string | null, hora?: string | null }>,
 * }} args
 */
export async function validateCheckoutConsentsRequest(admin, args) {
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
    requireMascotas: resolved.requireMascotas,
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

  return {
    ok: true,
    requireWithdrawal: resolved.requireWithdrawal,
    requireMascotas: resolved.requireMascotas,
    consents: validated.consents,
  };
}

/**
 * Inserta aceptaciones por cada booking_id. Fallos de insert no deben tumbar la reserva.
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {{
 *   userId: string,
 *   consents: {
 *     revision_precio_pago: boolean,
 *     intermediacion_inmediata: boolean,
 *     desistimiento_inicio_anticipado: boolean,
 *     mascota_microchip_vacunas?: boolean,
 *     mascota_no_peligroso?: boolean,
 *   },
 *   requireWithdrawal?: boolean,
 *   requireMascotas?: boolean,
 *   bookingIds: string[],
 *   ipAddress?: string | null,
 * }} args
 */
export async function recordCheckoutConsentsForBookings(admin, args) {
  const bookingIds = (args.bookingIds || []).filter(
    (id) => typeof id === "string" && id.length > 0,
  );
  if (bookingIds.length === 0) {
    return { ok: false, error: "Faltan booking_ids para guardar consentimientos." };
  }

  const rows = buildCheckoutConsentRows(args.userId, args.consents, {
    requireWithdrawal: args.requireWithdrawal === true,
    requireMascotas: args.requireMascotas === true,
    ipAddress: args.ipAddress ?? null,
    source: "api",
    bookingIds,
  });

  if (rows.length === 0) {
    return { ok: false, error: "Faltan aceptaciones de checkout." };
  }

  const { error: insertError } = await admin.from("user_consents").insert(rows);
  if (insertError) {
    return {
      ok: false,
      error:
        insertError.message ||
        "No se pudieron guardar las aceptaciones del checkout.",
    };
  }

  return { ok: true, rowsInserted: rows.length };
}

/**
 * @deprecated Prefer validateCheckoutConsentsRequest + recordCheckoutConsentsForBookings.
 * Valida y, si ok, inserta (sin booking_id salvo que se pase en args.bookingIds).
 */
export async function validateAndRecordCheckoutConsents(admin, args) {
  const validated = await validateCheckoutConsentsRequest(admin, args);
  if (!validated.ok) return validated;

  const bookingIds = Array.isArray(args.bookingIds) ? args.bookingIds : [];
  if (bookingIds.length === 0) {
    // Sin booking aún: no insertar aquí (complete lo hace tras crear reservas).
    return {
      ok: true,
      requireWithdrawal: validated.requireWithdrawal,
      requireMascotas: validated.requireMascotas,
      consents: validated.consents,
    };
  }

  const recorded = await recordCheckoutConsentsForBookings(admin, {
    userId: args.userId,
    consents: validated.consents,
    requireWithdrawal: validated.requireWithdrawal,
    requireMascotas: validated.requireMascotas,
    bookingIds,
    ipAddress: args.ipAddress ?? null,
  });
  if (!recorded.ok) {
    return {
      ok: false,
      status: 500,
      error: recorded.error,
      code: "checkout_consents_insert_failed",
    };
  }

  return {
    ok: true,
    requireWithdrawal: validated.requireWithdrawal,
    requireMascotas: validated.requireMascotas,
    consents: validated.consents,
  };
}
