/**
 * Catálogo y lógica de documentos del proveedor (Fase 3).
 * Fuente única de verdad — wizard y editar-perfil importan desde aquí.
 */

/** @typedef {'comun' | 'especifico' | 'opcional'} DocumentScope */
/** @typedef {'profile' | 'tabla' | 'texto'} DocumentStorage */
/**
 * @typedef {'uploaded' | 'missing' | 'optional_empty' | 'optional_uploaded' | 'not_applicable'} DocumentStatusState
 */

/**
 * @typedef {Object} DocumentDefinition
 * @property {string} id
 * @property {string} label
 * @property {DocumentScope} scope
 * @property {'alojamiento' | 'ninos' | 'mascotas' | null} vertical
 * @property {boolean} required - Bloquea avance en onboarding / validación de alta
 * @property {boolean} [requiredForPublish] - Bloquea publicación/activación del servicio
 * @property {DocumentStorage} storage
 * @property {string} [profileField] - Columna en profiles (storage === 'profile')
 * @property {string} [tableTipo] - Tipo en provider_documents (storage === 'tabla')
 * @property {string} [serviceField] - Campo texto en services (storage === 'texto')
 * @property {(verticales: string[]) => boolean} appliesTo
 */

/** IDs canónicos en provider_documents.tipo */
export const TABLE_DOCUMENT_TYPES = [
  "nru_comprobante",
  "seguro_hogar",
  "primeros_auxilios",
  "titulaciones",
  "certificaciones",
];

/** Alias legacy del wizard → ID canónico */
export const DOCUMENT_ID_ALIASES = {
  dni_propietario: "dni_nie",
  nru: "nru_texto",
};

/**
 * Catálogo completo de documentos.
 * @type {Record<string, DocumentDefinition>}
 */
export const PROVIDER_DOCUMENT_CATALOG = {
  dni_nie: {
    id: "dni_nie",
    label: "DNI / NIE / Pasaporte",
    scope: "comun",
    vertical: null,
    required: true,
    requiredForPublish: true,
    storage: "profile",
    profileField: "doc_dni_url",
    appliesTo: (verticales) => verticales.length > 0,
  },
  /** Legacy: ya no se pide ni bloquea (columna doc_antecedentes_url se anula en migración). */
  certificado_antecedentes: {
    id: "certificado_antecedentes",
    label: "Antecedentes penales",
    scope: "comun",
    vertical: null,
    required: false,
    requiredForPublish: false,
    storage: "profile",
    profileField: "doc_antecedentes_url",
    appliesTo: () => false,
  },
  certificado_delitos_sexuales: {
    id: "certificado_delitos_sexuales",
    label: "Certificado de delitos de naturaleza sexual",
    scope: "comun",
    vertical: null,
    required: true,
    requiredForPublish: true,
    storage: "profile",
    profileField: "doc_antecedentes_sexuales_url",
    emitidoAtField: "doc_antecedentes_sexuales_emitido_at",
    appliesTo: (verticales) => verticales.includes("ninos"),
  },
  nru_texto: {
    id: "nru_texto",
    label: "NRU (número de registro)",
    scope: "especifico",
    vertical: "alojamiento",
    required: true,
    requiredForPublish: true,
    storage: "texto",
    serviceField: "nru",
    appliesTo: (verticales) => verticales.includes("alojamiento"),
  },
  nru_comprobante: {
    id: "nru_comprobante",
    label: "Resolución NRU (PDF)",
    scope: "especifico",
    vertical: "alojamiento",
    required: false,
    requiredForPublish: true,
    storage: "tabla",
    tableTipo: "nru_comprobante",
    appliesTo: (verticales) => verticales.includes("alojamiento"),
  },
  seguro_hogar: {
    id: "seguro_hogar",
    label: "Seguro del hogar",
    scope: "opcional",
    vertical: "alojamiento",
    required: false,
    requiredForPublish: false,
    storage: "tabla",
    tableTipo: "seguro_hogar",
    appliesTo: (verticales) => verticales.includes("alojamiento"),
  },
  primeros_auxilios: {
    id: "primeros_auxilios",
    label: "Primeros auxilios",
    scope: "opcional",
    vertical: "ninos",
    required: false,
    requiredForPublish: false,
    storage: "tabla",
    tableTipo: "primeros_auxilios",
    appliesTo: (verticales) => verticales.includes("ninos"),
  },
  titulaciones: {
    id: "titulaciones",
    label: "Titulaciones",
    scope: "opcional",
    vertical: "ninos",
    required: false,
    requiredForPublish: false,
    storage: "tabla",
    tableTipo: "titulaciones",
    appliesTo: (verticales) => verticales.includes("ninos"),
  },
  certificaciones: {
    id: "certificaciones",
    label: "Certificaciones",
    scope: "opcional",
    vertical: "mascotas",
    required: false,
    requiredForPublish: false,
    storage: "tabla",
    tableTipo: "certificaciones",
    appliesTo: (verticales) => verticales.includes("mascotas"),
  },
};

/**
 * Compatibilidad con wizard (Fase 2): { title, required } por id.
 * @deprecated Usar PROVIDER_DOCUMENT_CATALOG en código nuevo.
 */
export const DOCUMENT_CATALOG = Object.fromEntries(
  Object.values(PROVIDER_DOCUMENT_CATALOG).map((def) => [
    def.id,
    { title: def.label, required: def.required },
  ]),
);

/** Mapeo docId → columna profiles (solo storage profile). */
export const DOC_ID_TO_PROFILE_FIELD = Object.fromEntries(
  Object.values(PROVIDER_DOCUMENT_CATALOG)
    .filter((def) => def.storage === "profile" && def.profileField)
    .flatMap((def) => [[def.id, def.profileField]]),
);

const SCOPE_ORDER = { comun: 0, especifico: 1, opcional: 2 };

/**
 * @param {string} docId
 * @returns {string}
 */
export function normalizeDocumentId(docId) {
  return DOCUMENT_ID_ALIASES[docId] || docId;
}

/**
 * @param {string} docId
 * @returns {DocumentDefinition | null}
 */
export function getDocumentDefinition(docId) {
  const id = normalizeDocumentId(docId);
  return PROVIDER_DOCUMENT_CATALOG[id] || null;
}

export function getProfileFieldForDocId(docId) {
  const def = getDocumentDefinition(docId);
  return def?.storage === "profile" ? def.profileField || null : null;
}

/**
 * @param {string[]} verticales
 * @returns {DocumentDefinition[]}
 */
export function getApplicableDocuments(verticales = []) {
  const verts = [...new Set(verticales)];
  const seen = new Set();

  const docs = Object.values(PROVIDER_DOCUMENT_CATALOG).filter((def) => {
    if (!def.appliesTo(verts)) return false;
    if (seen.has(def.id)) return false;
    seen.add(def.id);
    return true;
  });

  return docs.sort((a, b) => {
    const scopeDiff = SCOPE_ORDER[a.scope] - SCOPE_ORDER[b.scope];
    if (scopeDiff !== 0) return scopeDiff;
    if (a.required !== b.required) return a.required ? -1 : 1;
    return a.label.localeCompare(b.label, "es");
  });
}

/**
 * @typedef {Object} DocumentContext
 * @property {Record<string, string | null | undefined>} [profile]
 * @property {Array<{ tipo: string, url: string, vertical?: string | null }> | Record<string, string>} [providerDocuments]
 * @property {Array<{ vertical?: string, nru?: string, details?: { nru?: string } }>} [services]
 * @property {Record<string, File | unknown>} [sessionFiles]
 */

function normalizeProviderDocumentsMap(providerDocuments) {
  if (!providerDocuments) return {};
  if (Array.isArray(providerDocuments)) {
    return Object.fromEntries(
      providerDocuments.map((row) => [row.tipo, row.url]),
    );
  }
  return providerDocuments;
}

function getAlojamientoNru(services) {
  const list = Array.isArray(services) ? services : [];
  const aloj = list.find((s) => s.vertical === "alojamiento");
  const raw = aloj?.nru ?? aloj?.details?.nru ?? "";
  return String(raw).trim();
}

function hasProfileUrl(profile, field) {
  return !!(profile?.[field]?.trim?.() || profile?.[field]);
}

function hasTableUrl(providerDocsMap, tableTipo) {
  return !!(tableTipo && providerDocsMap[tableTipo]?.trim?.());
}

function hasSessionFile(sessionFiles, docId) {
  return !!(sessionFiles?.[docId] || sessionFiles?.[normalizeDocumentId(docId)]);
}

/**
 * Fecha de emisión del certificado de delitos sexuales.
 * Obligatorio, no futura, no anterior a 1 año (día inclusive).
 * @param {unknown} value - YYYY-MM-DD o Date
 * @param {{ today?: Date }} [opts]
 * @returns {{ ok: true, date: string } | { ok: false, error: string }}
 */
export function validateSexualesEmitidoAt(value, opts = {}) {
  const today = opts.today instanceof Date ? opts.today : new Date();
  const todayUtc = new Date(
    Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()),
  );

  let raw = "";
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    raw = value.toISOString().slice(0, 10);
  } else if (typeof value === "string") {
    raw = value.trim();
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return {
      ok: false,
      error: "Indica la fecha de emisión del certificado (AAAA-MM-DD).",
    };
  }

  const [y, m, d] = raw.split("-").map(Number);
  const emitido = new Date(Date.UTC(y, m - 1, d));
  if (
    emitido.getUTCFullYear() !== y ||
    emitido.getUTCMonth() !== m - 1 ||
    emitido.getUTCDate() !== d
  ) {
    return { ok: false, error: "La fecha de emisión no es válida." };
  }

  if (emitido.getTime() > todayUtc.getTime()) {
    return {
      ok: false,
      error: "La fecha de emisión no puede ser futura.",
    };
  }

  const min = new Date(todayUtc);
  min.setUTCFullYear(min.getUTCFullYear() - 1);
  if (emitido.getTime() < min.getTime()) {
    return {
      ok: false,
      error: "El certificado no puede tener más de 1 año de antigüedad.",
    };
  }

  return { ok: true, date: raw };
}

function hasValidSexualesEmitidoAt(profile) {
  const raw = profile?.doc_antecedentes_sexuales_emitido_at;
  if (!raw) return false;
  const asDate =
    typeof raw === "string" && raw.length >= 10 ? raw.slice(0, 10) : raw;
  return validateSexualesEmitidoAt(asDate).ok;
}

function isDocumentUploaded(def, context) {
  const profile = context.profile || {};
  const providerDocsMap = normalizeProviderDocumentsMap(context.providerDocuments);
  const sessionFiles = context.sessionFiles || {};

  if (hasSessionFile(sessionFiles, def.id)) {
    if (def.id === "certificado_delitos_sexuales") {
      return hasValidSexualesEmitidoAt(profile);
    }
    return true;
  }

  if (def.storage === "profile") {
    if (!hasProfileUrl(profile, def.profileField)) return false;
    if (def.id === "certificado_delitos_sexuales") {
      return hasValidSexualesEmitidoAt(profile);
    }
    return true;
  }

  if (def.storage === "tabla") {
    return hasTableUrl(providerDocsMap, def.tableTipo);
  }

  if (def.storage === "texto") {
    return getAlojamientoNru(context.services || []) !== "";
  }

  return false;
}

/**
 * @param {string} docId
 * @param {DocumentContext} context
 * @param {string[]} [verticales]
 * @returns {{ state: DocumentStatusState, definition: DocumentDefinition | null, uploaded: boolean }}
 */
export function getDocumentStatus(docId, context, verticales = []) {
  const definition = getDocumentDefinition(docId);
  if (!definition) {
    return { state: "not_applicable", definition: null, uploaded: false };
  }

  const verts = verticales.length > 0 ? verticales : inferVerticalesFromContext(context);
  if (!definition.appliesTo(verts)) {
    return { state: "not_applicable", definition, uploaded: false };
  }

  const uploaded = isDocumentUploaded(definition, context);

  if (uploaded) {
    return {
      state: definition.required || definition.requiredForPublish
        ? "uploaded"
        : "optional_uploaded",
      definition,
      uploaded: true,
    };
  }

  if (definition.required) {
    return { state: "missing", definition, uploaded: false };
  }

  if (definition.requiredForPublish) {
    return { state: "missing", definition, uploaded: false };
  }

  return { state: "optional_empty", definition, uploaded: false };
}

function inferVerticalesFromContext(context) {
  const fromServices = (context.services || [])
    .map((s) => s.vertical)
    .filter(Boolean);
  return [...new Set(fromServices)];
}

/**
 * Documentos obligatorios para avanzar en el onboarding (no incluye solo-publicación).
 * @param {string[]} verticales
 * @param {DocumentContext} context
 * @returns {DocumentDefinition[]}
 */
export function getMissingRequiredDocuments(verticales = [], context = {}) {
  return getApplicableDocuments(verticales).filter((def) => {
    if (!def.required) return false;
    return !isDocumentUploaded(def, context);
  });
}

/**
 * Documentos obligatorios para publicar/activar (p. ej. PDF NRU en alojamiento).
 * @param {string[]} verticales
 * @param {DocumentContext} context
 * @returns {DocumentDefinition[]}
 */
export function getMissingPublishDocuments(verticales = [], context = {}) {
  return getApplicableDocuments(verticales).filter((def) => {
    if (!def.requiredForPublish) return false;
    return !isDocumentUploaded(def, context);
  });
}

/**
 * Documentos NRU necesarios para activar alojamiento (sin DNI — lo cubre verificado).
 * @param {DocumentContext} context
 * @returns {DocumentDefinition[]}
 */
export function getMissingAlojamientoNruForPublish(context = {}) {
  return ["nru_texto", "nru_comprobante"]
    .map((id) => getDocumentDefinition(id))
    .filter(Boolean)
    .filter((def) => !isDocumentUploaded(def, context));
}

/**
 * Documentos que bloquean publicación para una vertical.
 * - alojamiento: NRU + otros no-perfil.
 * - ninos: DNI + certificado delitos sexuales (con fecha de emisión) salvo
 *   ninos_documentacion_aprobada (aprobación admin explícita).
 * - mascotas: DNI salvo mascotas_documentacion_aprobada.
 * @param {'alojamiento' | 'ninos' | 'mascotas'} vertical
 * @param {DocumentContext} context
 * @param {{ verificado?: boolean, ninos_documentacion_aprobada?: boolean, mascotas_documentacion_aprobada?: boolean } | null} [perfil]
 * @returns {DocumentDefinition[]}
 */
export function getMissingPublishDocumentsForVertical(
  vertical,
  context = {},
  perfil = null,
) {
  const verificado = perfil?.verificado === true;
  const ninosDocsOk = perfil?.ninos_documentacion_aprobada === true;
  const mascotasDocsOk = perfil?.mascotas_documentacion_aprobada === true;

  if (vertical === "alojamiento") {
    const nruMissing = getMissingAlojamientoNruForPublish(context);
    const other = getMissingPublishDocuments([vertical], context).filter(
      (def) =>
        def.storage !== "profile" &&
        def.id !== "nru_texto" &&
        def.id !== "nru_comprobante",
    );
    const seen = new Set();
    return [...nruMissing, ...other].filter((def) => {
      if (seen.has(def.id)) return false;
      seen.add(def.id);
      return true;
    });
  }

  if (vertical === "ninos") {
    // Aprobación admin = docs revisados; no re-listar faltantes por URL.
    if (ninosDocsOk) return [];
    return getMissingPublishDocuments([vertical], context);
  }

  if (vertical === "mascotas") {
    if (mascotasDocsOk) return [];
    return getMissingPublishDocuments([vertical], context);
  }

  return getMissingPublishDocuments([vertical], context).filter((def) => {
    if (verificado && def.storage === "profile") return false;
    return true;
  });
}

/**
 * Etiquetas legibles de documentos pendientes para publicar.
 */
export function formatMissingPublishDocumentLabels(missingDocs = []) {
  return missingDocs.map((def) => def.label).filter(Boolean);
}

/**
 * ¿NRU texto + PDF resolución listos para activar alojamiento?
 * @param {DocumentContext} context
 * @returns {boolean}
 */
export function alojamientoNruPublishReady(context = {}) {
  return getMissingAlojamientoNruForPublish(context).length === 0;
}

/**
 * ¿Puede activarse/publicarse el alojamiento? (NRU texto + PDF resolución + DNI vía catálogo completo)
 * @param {DocumentContext} context
 * @returns {boolean}
 */
export function canPublishAlojamiento(context) {
  return (
    getMissingPublishDocuments(["alojamiento"], context).length === 0
  );
}

/** Docs de perfil exigidos para aprobar documentación de niñera. */
export const NINOS_APROBACION_DOC_IDS = [
  "dni_nie",
  "certificado_delitos_sexuales",
];

/** Mapeo a ids del formulario admin "Solicitar documentos". */
export const NINOS_DOC_REQUESTABLE_IDS = {
  dni_nie: "dni_nie",
  certificado_delitos_sexuales: "delitos_sexuales",
};

/**
 * Estado de la documentación de niñera (DNI + delitos sexuales con fecha + flag admin).
 * @param {{
 *   doc_dni_url?: string|null,
 *   doc_antecedentes_sexuales_url?: string|null,
 *   doc_antecedentes_sexuales_emitido_at?: string|null,
 *   ninos_documentacion_aprobada?: boolean,
 *   ninos_documentacion_aprobada_at?: string|null,
 * } | null} profile
 */
export function getNinosDocumentacionStatus(profile) {
  const context = { profile: profile || {} };
  const missing = NINOS_APROBACION_DOC_IDS.map((id) => getDocumentDefinition(id))
    .filter(Boolean)
    .filter((def) => !isDocumentUploaded(def, context));

  const emitidoAt = profile?.doc_antecedentes_sexuales_emitido_at
    ? String(profile.doc_antecedentes_sexuales_emitido_at).slice(0, 10)
    : null;
  const emitidoValidation = emitidoAt
    ? validateSexualesEmitidoAt(emitidoAt)
    : { ok: false };

  return {
    allUploaded: missing.length === 0,
    missing,
    missingLabels: missing.map((d) => {
      if (
        d.id === "certificado_delitos_sexuales" &&
        hasProfileUrl(profile || {}, "doc_antecedentes_sexuales_url") &&
        !emitidoValidation.ok
      ) {
        return "Fecha de emisión del certificado de delitos sexuales";
      }
      return d.label;
    }),
    requestableIds: missing
      .map((d) => NINOS_DOC_REQUESTABLE_IDS[d.id])
      .filter(Boolean),
    approved: profile?.ninos_documentacion_aprobada === true,
    approvedAt: profile?.ninos_documentacion_aprobada_at || null,
    sexualesEmitidoAt: emitidoValidation.ok ? emitidoAt : null,
    hasSexualesEmitidoAt: emitidoValidation.ok === true,
  };
}

/** Docs de perfil exigidos para aprobar documentación de mascotas (solo DNI). */
export const MASCOTAS_APROBACION_DOC_IDS = ["dni_nie"];

/** Mapeo a ids del formulario admin "Solicitar documentos". */
export const MASCOTAS_DOC_REQUESTABLE_IDS = {
  dni_nie: "dni_nie",
};

/**
 * Estado de la documentación de mascotas (DNI + flag admin).
 * @param {{ doc_dni_url?: string|null, mascotas_documentacion_aprobada?: boolean, mascotas_documentacion_aprobada_at?: string|null } | null} profile
 */
export function getMascotasDocumentacionStatus(profile) {
  const context = { profile: profile || {} };
  const missing = MASCOTAS_APROBACION_DOC_IDS.map((id) =>
    getDocumentDefinition(id),
  )
    .filter(Boolean)
    .filter((def) => !isDocumentUploaded(def, context));

  return {
    allUploaded: missing.length === 0,
    missing,
    missingLabels: missing.map((d) => d.label),
    requestableIds: missing
      .map((d) => MASCOTAS_DOC_REQUESTABLE_IDS[d.id])
      .filter(Boolean),
    approved: profile?.mascotas_documentacion_aprobada === true,
    approvedAt: profile?.mascotas_documentacion_aprobada_at || null,
  };
}

/**
 * Agrupa documentos aplicables por scope para la UI.
 * @param {string[]} verticales
 */
export function groupApplicableDocuments(verticales = []) {
  const docs = getApplicableDocuments(verticales);
  return {
    comunes: docs.filter((d) => d.scope === "comun"),
    especificos: docs.filter((d) => d.scope === "especifico"),
    opcionales: docs.filter((d) => d.scope === "opcional"),
    all: docs,
  };
}
