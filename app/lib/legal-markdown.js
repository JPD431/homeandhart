import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { marked } from "marked";
import {
  LEGAL_DOCS_VERSION,
  LEGAL_PAGE_TO_DOCUMENT,
  formatLegalPublishedDateEs,
  legalUpdatedLabel,
} from "@/app/lib/legal-versions";

const DATE_MARKER = "[fecha de publicación]";

const renderer = new marked.Renderer();
renderer.html = function htmlToken(token) {
  const text =
    typeof token === "string"
      ? token
      : String(token?.text ?? token?.raw ?? "");
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
};

marked.setOptions({
  gfm: true,
  breaks: false,
  renderer,
});

/**
 * @param {string} pageKey terminos|privacidad|cancelaciones|cookies|aviso
 * @param {string} [version]
 * @param {string} [lang]
 */
export function legalMarkdownPath(
  pageKey,
  version = LEGAL_DOCS_VERSION,
  lang = "es",
) {
  const doc = LEGAL_PAGE_TO_DOCUMENT[pageKey];
  if (!doc) {
    throw new Error(`Página legal desconocida: ${pageKey}`);
  }
  return join(
    process.cwd(),
    "content",
    "legal",
    version,
    `${doc}.${lang}.md`,
  );
}

/**
 * @param {string} body
 * @returns {string}
 */
export function sha256Hex(body) {
  return createHash("sha256").update(String(body ?? ""), "utf8").digest("hex");
}

/**
 * Sustituye el marcador de fecha sin modificar el fichero en disco.
 * @param {string} markdown
 * @param {string} [publishedAt]
 */
export function applyLegalPublishedDate(markdown, publishedAt) {
  return String(markdown ?? "").split(DATE_MARKER).join(
    formatLegalPublishedDateEs(publishedAt),
  );
}

/**
 * Lee el Markdown oficial de content/legal/<version>/.
 * @param {string} pageKey
 * @param {{ version?: string, lang?: string }} [opts]
 */
export function loadLegalMarkdown(pageKey, opts = {}) {
  const version = opts.version || LEGAL_DOCS_VERSION;
  const lang = opts.lang || "es";
  const filePath = legalMarkdownPath(pageKey, version, lang);
  if (!existsSync(filePath)) {
    throw new Error(`No existe el documento legal: ${filePath}`);
  }
  const raw = readFileSync(filePath, "utf8");
  return {
    filePath,
    documentType: LEGAL_PAGE_TO_DOCUMENT[pageKey],
    version,
    lang,
    raw,
    sha256: sha256Hex(raw),
  };
}

/**
 * Extrae el H1 como título y deja el resto como cuerpo.
 * @param {string} markdown
 */
export function splitLegalTitleAndBody(markdown) {
  const text = String(markdown ?? "");
  const match = text.match(/^#\s+(.+?)\s*$/m);
  if (!match) {
    return { title: null, body: text.trim() };
  }
  const title = match[1].trim();
  const body = text.replace(match[0], "").trim();
  return { title, body };
}

/**
 * Renderiza Markdown de forma segura (sin HTML crudo ejecutable).
 * @param {string} markdown
 * @returns {string}
 */
export function renderLegalMarkdownToHtml(markdown) {
  const html = marked.parse(String(markdown ?? ""));
  const asString = typeof html === "string" ? html : String(html);
  // Scroll horizontal en móvil sin romper el layout de la tabla.
  return asString.replace(
    /<table>/g,
    '<div class="table-wrap"><table>',
  ).replace(/<\/table>/g, "</table></div>");
}

/**
 * Carga, sustituye fecha y renderiza un documento legal para la página.
 * @param {string} pageKey
 * @param {{ version?: string, lang?: string, publishedAt?: string }} [opts]
 */
export function getLegalPageContent(pageKey, opts = {}) {
  const loaded = loadLegalMarkdown(pageKey, opts);
  const withDate = applyLegalPublishedDate(loaded.raw, opts.publishedAt);
  const { title, body } = splitLegalTitleAndBody(withDate);
  const html = renderLegalMarkdownToHtml(body);
  return {
    ...loaded,
    withDate,
    title,
    html,
    updatedLabel: legalUpdatedLabel(opts.publishedAt),
    hasDateMarkerLeftover: withDate.includes(DATE_MARKER),
  };
}

export { DATE_MARKER };
