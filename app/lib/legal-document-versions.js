import { createHash } from "node:crypto";

export const LEGAL_DOCUMENT_TYPES = Object.freeze([
  "terminos",
  "privacidad",
  "cancelaciones",
  "cookies",
  "aviso_legal",
]);

export const LEGAL_DOCUMENT_LANGUAGES = Object.freeze(["es", "en"]);

/**
 * SHA-256 hex del cuerpo del documento.
 * @param {string} body
 * @returns {string}
 */
export function sha256Hex(body) {
  return createHash("sha256").update(String(body ?? ""), "utf8").digest("hex");
}

/**
 * Planifica insertar una versión nueva y cerrar la anterior vigente
 * del mismo document_type + language.
 *
 * @param {{
 *   existing?: Array<{
 *     id: string,
 *     document_type: string,
 *     language: string,
 *     version: string,
 *     vigente_hasta?: string|null,
 *   }>,
 *   documentType: string,
 *   language: string,
 *   version: string,
 *   body: string,
 *   now?: Date|string|number,
 * }} input
 * @returns {{
 *   insert: {
 *     document_type: string,
 *     language: string,
 *     version: string,
 *     body: string,
 *     sha256: string,
 *     vigente_desde: string,
 *     vigente_hasta: null,
 *   },
 *   closePreviousId: string|null,
 *   closePreviousUntil: string|null,
 * }}
 */
export function planRegisterLegalVersion(input) {
  const documentType = String(input.documentType || "").trim();
  const language = String(input.language || "").trim();
  const version = String(input.version || "").trim();
  const body = String(input.body ?? "");

  if (!LEGAL_DOCUMENT_TYPES.includes(documentType)) {
    throw new Error(`document_type inválido: ${documentType}`);
  }
  if (!LEGAL_DOCUMENT_LANGUAGES.includes(language)) {
    throw new Error(`language inválido: ${language}`);
  }
  if (!version) {
    throw new Error("version requerida");
  }
  if (!body.trim()) {
    throw new Error("body vacío");
  }

  const now = input.now ? new Date(input.now) : new Date();
  if (!Number.isFinite(now.getTime())) {
    throw new Error("now inválido");
  }
  const nowIso = now.toISOString();

  const sameKey = (input.existing || []).filter(
    (row) =>
      row.document_type === documentType &&
      row.language === language &&
      row.version === version,
  );
  if (sameKey.length > 0) {
    throw new Error(
      `ya existe ${documentType}/${language}/${version}`,
    );
  }

  const previousOpen = (input.existing || [])
    .filter(
      (row) =>
        row.document_type === documentType &&
        row.language === language &&
        row.vigente_hasta == null,
    )
    .sort((a, b) => String(b.id).localeCompare(String(a.id)));

  const closePreviousId = previousOpen[0]?.id ?? null;

  return {
    insert: {
      document_type: documentType,
      language,
      version,
      body,
      sha256: sha256Hex(body),
      vigente_desde: nowIso,
      vigente_hasta: null,
    },
    closePreviousId,
    closePreviousUntil: closePreviousId ? nowIso : null,
  };
}
