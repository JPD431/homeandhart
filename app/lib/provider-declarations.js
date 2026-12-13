import { LEGAL_DOCS_VERSION } from "@/app/lib/legal-versions";
import { isValidSpanishNifCif, normalizeNifCif } from "@/app/lib/nif-cif";
import { normalizeNombreComercial } from "@/app/lib/provider-display";
import { isTruthyConsent } from "@/app/lib/registration-consents";

export const PROVIDER_TYPES = {
  particular: "particular",
  profesional: "profesional",
};

export const PROVIDER_DECLARATION_TYPES = {
  veracidadNormativa: "veracidad_normativa",
  stripeConnect: "stripe_connect",
  responsabilidadFiscal: "responsabilidad_fiscal",
};

/** Declaraciones específicas por vertical de anuncio. */
export const VERTICAL_DECLARATION_TYPES = {
  alojamiento: "derecho_alojamiento",
  ninos: "requisitos_legales_ninos",
  mascotas: "requisitos_legales_mascotas",
};

export const VERTICAL_DECLARATION_TYPE_LIST = Object.values(
  VERTICAL_DECLARATION_TYPES,
);

export const REQUIRED_PROVIDER_DECLARATION_KEYS = [
  "veracidad_normativa",
  "stripe_connect",
  "responsabilidad_fiscal",
];

export const ALL_PROVIDER_DECLARATION_TYPES = [
  ...REQUIRED_PROVIDER_DECLARATION_KEYS,
  ...VERTICAL_DECLARATION_TYPE_LIST,
];

/**
 * @param {unknown} value
 * @returns {"alojamiento" | "ninos" | "mascotas" | null}
 */
export function normalizeProviderVertical(value) {
  if (value === "alojamiento" || value === "ninos" || value === "mascotas") {
    return value;
  }
  return null;
}

/**
 * @param {unknown} verticals
 * @returns {Array<"alojamiento" | "ninos" | "mascotas">}
 */
export function normalizeProviderVerticals(verticals = []) {
  const list = Array.isArray(verticals) ? verticals : [];
  const out = [];
  const seen = new Set();
  for (const v of list) {
    const n = normalizeProviderVertical(v);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  return out;
}

/**
 * @param {string | null | undefined} vertical
 * @returns {string | null}
 */
export function verticalDeclarationType(vertical) {
  const n = normalizeProviderVertical(vertical);
  return n ? VERTICAL_DECLARATION_TYPES[n] : null;
}

/**
 * Tipos de declaración vertical exigidos por las verticales dadas.
 * @param {unknown} verticals
 * @returns {string[]}
 */
export function getRequiredVerticalDeclarationTypes(verticals = []) {
  return normalizeProviderVerticals(verticals)
    .map((v) => VERTICAL_DECLARATION_TYPES[v])
    .filter(Boolean);
}

/**
 * @param {unknown} accepted
 * @returns {Set<string>}
 */
export function toAcceptedDeclarationSet(accepted) {
  if (accepted instanceof Set) return accepted;
  if (Array.isArray(accepted)) {
    return new Set(
      accepted.filter((t) => typeof t === "string" && t.length > 0),
    );
  }
  return new Set();
}

/**
 * Declaraciones verticales aún no aceptadas.
 * @param {unknown} verticals
 * @param {Iterable<string> | Set<string> | string[] | null | undefined} acceptedTypes
 * @returns {string[]}
 */
export function getMissingVerticalDeclarationTypes(
  verticals = [],
  acceptedTypes = [],
) {
  const accepted = toAcceptedDeclarationSet(acceptedTypes);
  return getRequiredVerticalDeclarationTypes(verticals).filter(
    (docType) => !accepted.has(docType),
  );
}

/**
 * ¿Falta alguna declaración de vertical para publicar/activar?
 * @param {unknown} verticals
 * @param {Iterable<string> | Set<string> | string[] | null | undefined} acceptedTypes
 */
export function needsVerticalProviderDeclarations(
  verticals = [],
  acceptedTypes = [],
) {
  return getMissingVerticalDeclarationTypes(verticals, acceptedTypes).length > 0;
}

/**
 * ¿Falta completar el paso de declaraciones de perfil (tipo / NIF)?
 * @param {{ tipo_proveedor?: string | null, nif_cif?: string | null } | null | undefined} perfil
 */
export function profileNeedsProviderDeclarations(perfil) {
  const tipo = normalizeProviderType(perfil?.tipo_proveedor);
  if (!tipo) return true;
  if (tipo === PROVIDER_TYPES.profesional && !normalizeNifCif(perfil?.nif_cif)) {
    return true;
  }
  return false;
}

/**
 * ¿Hay que pedir declaraciones (perfil y/o verticales pendientes)?
 * @param {{ tipo_proveedor?: string | null, nif_cif?: string | null } | null | undefined} perfil
 * @param {unknown} verticals
 * @param {Iterable<string> | Set<string> | string[] | null | undefined} acceptedTypes
 */
export function needsAnyProviderDeclarations(
  perfil,
  verticals = [],
  acceptedTypes = [],
) {
  return (
    profileNeedsProviderDeclarations(perfil) ||
    needsVerticalProviderDeclarations(verticals, acceptedTypes)
  );
}

/**
 * Casilla vertical en "+ Crear anuncio": solo tras elegir vertical y si falta aceptar.
 * No usar el default preseleccionado ni anuncios ya existentes.
 * @param {boolean} createVerticalPicked
 * @param {unknown} vertical
 * @param {Iterable<string> | Set<string> | string[] | null | undefined} acceptedTypes
 */
export function shouldShowCreateVerticalDeclaration(
  createVerticalPicked,
  vertical,
  acceptedTypes = [],
) {
  if (!createVerticalPicked) return false;
  const n = normalizeProviderVertical(vertical);
  if (!n) return false;
  return needsVerticalProviderDeclarations([n], acceptedTypes);
}

/**
 * @param {unknown} value
 * @returns {"particular" | "profesional" | null}
 */
export function normalizeProviderType(value) {
  if (value === PROVIDER_TYPES.particular || value === PROVIDER_TYPES.profesional) {
    return value;
  }
  return null;
}

/**
 * @param {Record<string, unknown>} payload
 * @param {{
 *   requiredVerticalTypes?: string[],
 *   skipProfileFields?: boolean,
 * }} [opts]
 * @returns {{
 *   ok: true,
 *   tipo_proveedor: "particular" | "profesional" | null,
 *   nif_cif: string | null,
 *   nombre_comercial: string | null,
 *   consents: Record<string, boolean>,
 *   skipProfileFields: boolean,
 * } | { ok: false, error: string, missing: string[] }}
 */
export function validateProviderDeclarations(payload = {}, opts = {}) {
  const missing = [];
  const skipProfileFields = opts.skipProfileFields === true;
  const requiredVerticalTypes = (
    Array.isArray(opts.requiredVerticalTypes)
      ? opts.requiredVerticalTypes
      : []
  ).filter((t) => VERTICAL_DECLARATION_TYPE_LIST.includes(t));

  /** @type {Record<string, boolean>} */
  const consents = {};

  if (!skipProfileFields) {
    const tipo = normalizeProviderType(payload.tipo_proveedor);
    if (!tipo) missing.push("tipo_proveedor");

    consents.veracidad_normativa = isTruthyConsent(payload.veracidad_normativa);
    consents.stripe_connect = isTruthyConsent(payload.stripe_connect);
    consents.responsabilidad_fiscal = isTruthyConsent(
      payload.responsabilidad_fiscal,
    );
    // Opcional: promoción de perfil/anuncios (antes en registro).
    consents.autorizacion_publicidad = isTruthyConsent(
      payload.autorizacion_publicidad,
    );

    for (const key of REQUIRED_PROVIDER_DECLARATION_KEYS) {
      if (!consents[key]) missing.push(key);
    }

    const nif = normalizeNifCif(payload.nif_cif);
    if (tipo === PROVIDER_TYPES.profesional) {
      if (!nif) {
        missing.push("nif_cif");
      } else if (!isValidSpanishNifCif(nif)) {
        return {
          ok: false,
          missing: ["nif_cif"],
          error: "El NIF/CIF no tiene un formato válido.",
        };
      }
    }

    const nombreNorm = normalizeNombreComercial(payload.nombre_comercial);
    if (!nombreNorm.ok) {
      return {
        ok: false,
        missing: ["nombre_comercial"],
        error: nombreNorm.error,
      };
    }

    for (const docType of requiredVerticalTypes) {
      consents[docType] = isTruthyConsent(payload[docType]);
      if (!consents[docType]) missing.push(docType);
    }

    if (missing.length > 0) {
      return {
        ok: false,
        missing,
        error:
          "Debes indicar el tipo de proveedor (y NIF/CIF si eres profesional) y marcar las declaraciones obligatorias.",
      };
    }

    return {
      ok: true,
      tipo_proveedor: tipo,
      nif_cif: tipo === PROVIDER_TYPES.profesional ? nif : null,
      nombre_comercial:
        tipo === PROVIDER_TYPES.profesional ? nombreNorm.nombre_comercial : null,
      consents,
      skipProfileFields: false,
    };
  }

  for (const docType of requiredVerticalTypes) {
    consents[docType] = isTruthyConsent(payload[docType]);
    if (!consents[docType]) missing.push(docType);
  }

  if (requiredVerticalTypes.length === 0) {
    return {
      ok: false,
      missing: ["required_vertical_types"],
      error: "No hay declaraciones pendientes que guardar.",
    };
  }

  if (missing.length > 0) {
    return {
      ok: false,
      missing,
      error: "Debes marcar las declaraciones obligatorias de tu actividad.",
    };
  }

  return {
    ok: true,
    tipo_proveedor: null,
    nif_cif: null,
    nombre_comercial: null,
    consents,
    skipProfileFields: true,
  };
}

/**
 * @param {string} userId
 * @param {Extract<ReturnType<typeof validateProviderDeclarations>, { ok: true }>} validated
 * @param {{
 *   ipAddress?: string | null,
 *   acceptedAt?: string,
 *   source?: string,
 *   alreadyAccepted?: Iterable<string> | string[],
 * }} [opts]
 */
export function buildProviderDeclarationConsentRows(userId, validated, opts = {}) {
  const source = opts.source || "api";
  const acceptedAt = opts.acceptedAt || new Date().toISOString();
  const ip =
    typeof opts.ipAddress === "string" && opts.ipAddress.trim()
      ? opts.ipAddress.trim().slice(0, 128)
      : null;
  const version = LEGAL_DOCS_VERSION;
  const already = toAcceptedDeclarationSet(opts.alreadyAccepted);

  /** @type {string[]} */
  const types = [];
  if (!validated.skipProfileFields) {
    types.push(
      PROVIDER_DECLARATION_TYPES.veracidadNormativa,
      PROVIDER_DECLARATION_TYPES.stripeConnect,
      PROVIDER_DECLARATION_TYPES.responsabilidadFiscal,
    );
    if (validated.consents?.autorizacion_publicidad === true) {
      types.push("autorizacion_publicidad");
    }
  }
  for (const [docType, accepted] of Object.entries(validated.consents || {})) {
    if (
      VERTICAL_DECLARATION_TYPE_LIST.includes(docType) &&
      accepted === true &&
      !types.includes(docType)
    ) {
      types.push(docType);
    }
  }

  return types
    .filter((document_type) => !already.has(document_type))
    .map((document_type) => ({
      user_id: userId,
      document_type,
      document_version: version,
      accepted_at: acceptedAt,
      source,
      ip_address: ip,
    }));
}

/**
 * Carga document_type de declaraciones de proveedor ya aceptadas.
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {string} userId
 * @returns {Promise<string[]>}
 */
export async function loadAcceptedProviderDeclarationTypes(admin, userId) {
  if (!admin || !userId) return [];
  const { data, error } = await admin
    .from("user_consents")
    .select("document_type")
    .eq("user_id", userId)
    .in("document_type", ALL_PROVIDER_DECLARATION_TYPES);

  if (error) {
    console.error(
      "[provider-declarations] loadAcceptedProviderDeclarationTypes:",
      error.message,
    );
    return [];
  }
  return [
    ...new Set(
      (data || [])
        .map((r) => r.document_type)
        .filter((t) => typeof t === "string"),
    ),
  ];
}
