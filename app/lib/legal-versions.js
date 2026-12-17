/**
 * Versiones vigentes de documentos legales (RGPD / evidencia de consentimiento).
 *
 * Al publicar textos definitivos, cambia SOLO LEGAL_DOCS_VERSION (p. ej. "2026-12"):
 * las páginas legales, el registro, el aviso de cookies y el ConsentGate la leen de aquí.
 * Los usuarios con versión distinta deberán reaceptar (ConsentGate).
 *
 * LEGAL_PUBLISHED_AT es la fecha de publicación mostrada al sustituir
 * "[fecha de publicación]" en los Markdown (no se editan los .md).
 */
export const LEGAL_DOCS_VERSION = "2026-12";

export const TERMS_VERSION = LEGAL_DOCS_VERSION;
export const PRIVACY_VERSION = LEGAL_DOCS_VERSION;

/** Fecha de publicación de la versión vigente (ISO yyyy-mm-dd). */
export const LEGAL_PUBLISHED_AT = "2026-12-17";

const MESES_ES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

/**
 * "17 de diciembre de 2026" a partir de LEGAL_PUBLISHED_AT (o ISO yyyy-mm-dd).
 * @param {string} [isoDate]
 */
export function formatLegalPublishedDateEs(isoDate = LEGAL_PUBLISHED_AT) {
  const [year, month, day] = String(isoDate || "").split("-");
  const mes = MESES_ES[Number(month) - 1];
  const dia = String(Number(day));
  if (!year || !mes || !Number.isFinite(Number(day))) {
    return String(isoDate || "");
  }
  return `${dia} de ${mes} de ${year}`;
}

/** "Última actualización: 17 de diciembre de 2026" */
export function legalUpdatedLabel(publishedAt = LEGAL_PUBLISHED_AT) {
  return `Última actualización: ${formatLegalPublishedDateEs(publishedAt)}`;
}

export const LEGAL_DOC_PATHS = {
  terminos: "/legal/terminos",
  privacidad: "/legal/privacidad",
  cancelaciones: "/legal/cancelaciones",
  cookies: "/legal/cookies",
  aviso: "/legal/aviso",
};

/**
 * Mapeo página pública → nombre de fichero / document_type en archivo.
 * La ruta es /legal/aviso; el fichero y la BD usan aviso_legal.
 */
export const LEGAL_PAGE_TO_DOCUMENT = {
  terminos: "terminos",
  privacidad: "privacidad",
  cancelaciones: "cancelaciones",
  cookies: "cookies",
  aviso: "aviso_legal",
};

/** Textos legales definitivos publicados: indexables y en el sitemap. */
export const LEGAL_FINAL = true;
