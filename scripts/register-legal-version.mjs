#!/usr/bin/env node
/**
 * Registra una versión de documento legal en public.legal_document_versions.
 *
 * Uso:
 *   node scripts/register-legal-version.mjs <version> <documento> <idioma>
 *
 * Ejemplo:
 *   node scripts/register-legal-version.mjs 2026-08 terminos es
 *
 * Lee: content/legal/<version>/<documento>.<idioma>.md
 * Calcula sha256, inserta la fila y cierra (vigente_hasta=now) la anterior
 * vigente del mismo documento+idioma.
 *
 * Requiere NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en el entorno
 * (o en .env.local).
 */

import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

const DOCUMENT_TYPES = [
  "terminos",
  "privacidad",
  "cancelaciones",
  "cookies",
  "aviso_legal",
];
const LANGUAGES = ["es", "en"];

function loadEnvLocal() {
  const envPath = join(ROOT, ".env.local");
  if (!existsSync(envPath)) return;
  const text = readFileSync(envPath, "utf8");
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

function sha256Hex(body) {
  return createHash("sha256").update(String(body ?? ""), "utf8").digest("hex");
}

function usage() {
  console.error(
    "Uso: node scripts/register-legal-version.mjs <version> <documento> <idioma>",
  );
  console.error(`  documento: ${DOCUMENT_TYPES.join("|")}`);
  console.error(`  idioma: ${LANGUAGES.join("|")}`);
  process.exit(1);
}

async function main() {
  const [, , version, documento, idioma] = process.argv;
  if (!version || !documento || !idioma) usage();
  if (!DOCUMENT_TYPES.includes(documento)) {
    console.error(`documento inválido: ${documento}`);
    usage();
  }
  if (!LANGUAGES.includes(idioma)) {
    console.error(`idioma inválido: ${idioma}`);
    usage();
  }

  const filePath = join(
    ROOT,
    "content",
    "legal",
    version,
    `${documento}.${idioma}.md`,
  );
  if (!existsSync(filePath)) {
    console.error(`No existe el fichero: ${filePath}`);
    process.exit(1);
  }

  const body = readFileSync(filePath, "utf8");
  if (!body.trim()) {
    console.error("El fichero está vacío");
    process.exit(1);
  }

  loadEnvLocal();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error(
      "Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY",
    );
    process.exit(1);
  }

  const admin = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const nowIso = new Date().toISOString();
  const hash = sha256Hex(body);

  const { data: existingSame, error: sameErr } = await admin
    .from("legal_document_versions")
    .select("id")
    .eq("document_type", documento)
    .eq("language", idioma)
    .eq("version", version)
    .maybeSingle();

  if (sameErr) {
    console.error("Error comprobando versión:", sameErr.message);
    process.exit(1);
  }
  if (existingSame) {
    console.error(
      `Ya existe ${documento}/${idioma}/${version} (id=${existingSame.id})`,
    );
    process.exit(1);
  }

  const { data: previous, error: prevErr } = await admin
    .from("legal_document_versions")
    .select("id, version")
    .eq("document_type", documento)
    .eq("language", idioma)
    .is("vigente_hasta", null)
    .order("vigente_desde", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (prevErr) {
    console.error("Error buscando versión vigente:", prevErr.message);
    process.exit(1);
  }

  if (previous?.id) {
    const { error: closeErr } = await admin
      .from("legal_document_versions")
      .update({ vigente_hasta: nowIso })
      .eq("id", previous.id)
      .is("vigente_hasta", null);

    if (closeErr) {
      console.error("Error cerrando versión anterior:", closeErr.message);
      process.exit(1);
    }
    console.log(
      `Cerrada versión anterior ${previous.version} (id=${previous.id}) → vigente_hasta=${nowIso}`,
    );
  }

  const { data: inserted, error: insertErr } = await admin
    .from("legal_document_versions")
    .insert({
      document_type: documento,
      language: idioma,
      version,
      body,
      sha256: hash,
      vigente_desde: nowIso,
      vigente_hasta: null,
    })
    .select("id, sha256")
    .single();

  if (insertErr) {
    console.error("Error insertando:", insertErr.message);
    process.exit(1);
  }

  console.log(
    `Registrada ${documento}/${idioma}/${version} id=${inserted.id} sha256=${inserted.sha256}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
