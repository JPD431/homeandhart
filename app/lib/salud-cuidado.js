import { LEGAL_DOCS_VERSION } from "@/app/lib/legal-versions";
import { getBookingEffectiveEndDate } from "@/app/lib/plazo-reserva";
import { isTruthyConsent } from "@/app/lib/registration-consents";

export const SALUD_CONSENT_TYPES = {
  consentimiento: "salud_consentimiento",
  legitimacion: "salud_legitimacion",
};

/** Estados en los que cliente/proveedor pueden ver los datos de cuidado. */
export const SALUD_VISIBLE_ESTADOS = Object.freeze([
  "confirmada",
  "en_curso",
  "completada",
]);

/** Días tras el fin efectivo del servicio para purgar filas. */
export const SALUD_PURGA_DIAS_TRAS_FIN = 30;

export const SALUD_FIELD_LIMITS = Object.freeze({
  alergias: 1000,
  medicacion: 1000,
  situacion_urgencia: 1000,
  alimentacion: 1000,
  necesidades_especiales: 1000,
  contacto_emergencia_nombre: 200,
  contacto_emergencia_telefono: 40,
});

const TEXT_FIELDS = [
  "alergias",
  "medicacion",
  "situacion_urgencia",
  "alimentacion",
  "necesidades_especiales",
  "contacto_emergencia_nombre",
  "contacto_emergencia_telefono",
];

/**
 * @param {unknown} value
 * @param {number} max
 * @returns {string | null}
 */
function trimField(value, max) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, max);
}

/**
 * ¿Hay al menos un campo de salud con contenido?
 * @param {Record<string, unknown> | null | undefined} raw
 */
export function saludCuidadoHasData(raw) {
  if (!raw || typeof raw !== "object") return false;
  for (const key of TEXT_FIELDS) {
    if (typeof raw[key] === "string" && raw[key].trim()) return true;
  }
  return false;
}

/**
 * Visibilidad en UI: participante + estado permitido.
 * @param {{
 *   estado?: string | null,
 *   viewerRole?: 'cliente' | 'proveedor' | null,
 *   isCliente?: boolean,
 *   isProveedor?: boolean,
 * }} args
 */
export function canViewSaludCuidado(args = {}) {
  const estado = args.estado;
  if (!SALUD_VISIBLE_ESTADOS.includes(estado)) return false;
  if (args.viewerRole === "cliente" || args.viewerRole === "proveedor") {
    return true;
  }
  return args.isCliente === true || args.isProveedor === true;
}

/**
 * Normaliza y valida el payload del cliente.
 * - Sin niñera + con datos → 400
 * - Sin datos → skip (no guardar, no casillas)
 * - Con datos → ambas casillas obligatorias + límites
 *
 * @param {{
 *   body: Record<string, unknown>,
 *   hasNinosVertical: boolean,
 * }} args
 * @returns {{
 *   ok: true,
 *   skip: true,
 * } | {
 *   ok: true,
 *   skip: false,
 *   row: Record<string, string | null>,
 *   consents: { consentimiento: true, legitimacion: true },
 * } | {
 *   ok: false,
 *   status: number,
 *   error: string,
 *   code?: string,
 *   missing?: string[],
 * }}
 */
export function validateSaludCuidadoForComplete({
  body,
  hasNinosVertical,
}) {
  const raw =
    body?.salud_cuidado && typeof body.salud_cuidado === "object"
      ? body.salud_cuidado
      : body?.saludCuidado && typeof body.saludCuidado === "object"
        ? body.saludCuidado
        : null;

  const hasData = saludCuidadoHasData(raw);

  if (!hasNinosVertical) {
    if (hasData) {
      return {
        ok: false,
        status: 400,
        error:
          "Los datos de cuidado solo se admiten en reservas con servicio de niñera.",
        code: "salud_cuidado_vertical",
      };
    }
    return { ok: true, skip: true };
  }

  if (!hasData) {
    return { ok: true, skip: true };
  }

  const missing = [];
  const consentimiento =
    isTruthyConsent(raw?.consentimiento) ||
    isTruthyConsent(body?.salud_consentimiento) ||
    isTruthyConsent(raw?.salud_consentimiento);
  const legitimacion =
    isTruthyConsent(raw?.legitimacion) ||
    isTruthyConsent(body?.salud_legitimacion) ||
    isTruthyConsent(raw?.salud_legitimacion);

  if (!consentimiento) missing.push("salud_consentimiento");
  if (!legitimacion) missing.push("salud_legitimacion");

  if (missing.length > 0) {
    return {
      ok: false,
      status: 400,
      error:
        "Si facilitas datos de salud o cuidado, debes marcar las casillas de consentimiento y legitimación.",
      code: "salud_cuidado_consents_required",
      missing,
    };
  }

  /** @type {Record<string, string | null>} */
  const row = {};
  for (const key of TEXT_FIELDS) {
    const max = SALUD_FIELD_LIMITS[key];
    const value = trimField(raw?.[key], max);
    if (
      typeof raw?.[key] === "string" &&
      raw[key].trim().length > max
    ) {
      return {
        ok: false,
        status: 400,
        error: `El campo ${key} no puede superar ${max} caracteres.`,
        code: "salud_cuidado_field_too_long",
      };
    }
    row[key] = value;
  }

  return {
    ok: true,
    skip: false,
    row,
    consents: { consentimiento: true, legitimacion: true },
  };
}

/**
 * @param {string} userId
 * @param {string} bookingId
 * @param {{ ipAddress?: string | null, acceptedAt?: string, source?: string }} [opts]
 */
export function buildSaludConsentRows(userId, bookingId, opts = {}) {
  const acceptedAt = opts.acceptedAt || new Date().toISOString();
  const ip =
    typeof opts.ipAddress === "string" && opts.ipAddress.trim()
      ? opts.ipAddress.trim().slice(0, 128)
      : null;
  const source = opts.source || "api";
  return [
    {
      user_id: userId,
      document_type: SALUD_CONSENT_TYPES.consentimiento,
      document_version: LEGAL_DOCS_VERSION,
      accepted_at: acceptedAt,
      source,
      ip_address: ip,
      booking_id: bookingId,
    },
    {
      user_id: userId,
      document_type: SALUD_CONSENT_TYPES.legitimacion,
      document_version: LEGAL_DOCS_VERSION,
      accepted_at: acceptedAt,
      source,
      ip_address: ip,
      booking_id: bookingId,
    },
  ];
}

/**
 * Inserta fila + consentimientos. Fallo → ok:false (la reserva debe abortar).
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {{
 *   userId: string,
 *   bookingId: string,
 *   row: Record<string, string | null>,
 *   ipAddress?: string | null,
 * }} args
 */
export async function persistSaludCuidadoForBooking(admin, args) {
  const bookingId = args.bookingId;
  if (!bookingId) {
    return { ok: false, error: "Falta booking_id para datos de cuidado." };
  }

  const { error: insertError } = await admin
    .from("booking_salud_cuidado")
    .upsert(
      {
        booking_id: bookingId,
        ...args.row,
      },
      { onConflict: "booking_id" },
    );

  if (insertError) {
    return {
      ok: false,
      error:
        insertError.message ||
        "No se pudieron guardar los datos de cuidado.",
    };
  }

  const consentRows = buildSaludConsentRows(args.userId, bookingId, {
    ipAddress: args.ipAddress ?? null,
  });
  const { error: consentError } = await admin
    .from("user_consents")
    .insert(consentRows);

  if (consentError) {
    // Rollback de la fila de salud para no dejar datos sin prueba de aceptación
    try {
      await admin
        .from("booking_salud_cuidado")
        .delete()
        .eq("booking_id", bookingId);
    } catch {
      /* ignore */
    }
    return {
      ok: false,
      error:
        consentError.message ||
        "No se pudo guardar la prueba de aceptación de los datos de cuidado.",
    };
  }

  return { ok: true };
}

/**
 * Encuentra el booking_id de niñera entre los insertados.
 * @param {Array<{ id: string, service_id?: string }>} insertedBookings
 * @param {Map<string, { vertical?: string | null }> | Record<string, { vertical?: string | null }>} serviceMap
 */
export function findNinosBookingId(insertedBookings, serviceMap) {
  const get =
    serviceMap instanceof Map
      ? (id) => serviceMap.get(id)
      : (id) => serviceMap?.[id];
  for (const b of insertedBookings || []) {
    const svc = get(b.service_id);
    if (svc?.vertical === "ninos") return b.id;
  }
  return null;
}

/**
 * ¿La fila debe purgarse por antigüedad (30 días tras fin efectivo)?
 * @param {{ fecha_inicio?: string | null, fecha_fin?: string | null }} booking
 * @param {Date} [now]
 */
export function shouldPurgeSaludByAge(booking, now = new Date()) {
  const end = getBookingEffectiveEndDate(booking);
  if (!end) return false;
  const endMs = Date.parse(`${end}T00:00:00.000Z`);
  if (!Number.isFinite(endMs)) return false;
  // 30 días después del día de fin efectivo (00:00 UTC del fin + 30d).
  const purgeAt = endMs + SALUD_PURGA_DIAS_TRAS_FIN * 24 * 60 * 60 * 1000;
  return now.getTime() >= purgeAt;
}

/**
 * Estados de reserva en los que se borran los datos de inmediato.
 */
export const SALUD_PURGE_ESTADOS_INMEDIATOS = Object.freeze([
  "cancelada",
  "cancelada_proveedor",
  "cancelada_garantia",
  "rechazada",
]);

/**
 * @param {string | null | undefined} estado
 */
export function shouldPurgeSaludByEstado(estado) {
  return SALUD_PURGE_ESTADOS_INMEDIATOS.includes(estado);
}

/**
 * Borra filas de salud del cliente (antes de la RPC de anonimización).
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {string} userId
 */
export async function deleteSaludCuidadoForCliente(admin, userId) {
  if (!admin || !userId) {
    return { ok: false, deleted: 0, error: "missing_args" };
  }

  const { data: bookings, error: listError } = await admin
    .from("bookings")
    .select("id")
    .eq("cliente_id", userId);

  if (listError) {
    return { ok: false, deleted: 0, error: listError.message };
  }

  const ids = (bookings || []).map((b) => b.id).filter(Boolean);
  if (ids.length === 0) {
    return { ok: true, deleted: 0 };
  }

  const { data: deleted, error: delError } = await admin
    .from("booking_salud_cuidado")
    .delete()
    .in("booking_id", ids)
    .select("booking_id");

  if (delError) {
    return { ok: false, deleted: 0, error: delError.message };
  }

  return { ok: true, deleted: (deleted || []).length };
}
