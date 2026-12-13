/**
 * Caducidad del certificado de delitos sexuales:
 * caduca = fecha de emisión + 1 año (día inclusive de caducidad = ya vencido).
 */

/**
 * @param {unknown} value
 * @returns {string | null} YYYY-MM-DD
 */
export function normalizeEmitidoDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value.trim())) {
    return value.trim().slice(0, 10);
  }
  return null;
}

/**
 * @param {string} emitidoYmd YYYY-MM-DD
 * @returns {string} YYYY-MM-DD (emisión + 1 año)
 */
export function sexualesCaducaYmd(emitidoYmd) {
  const [y, m, d] = emitidoYmd.split("-").map(Number);
  const dt = new Date(Date.UTC(y + 1, m - 1, d));
  return dt.toISOString().slice(0, 10);
}

/**
 * @param {Date} [now]
 * @returns {string} YYYY-MM-DD UTC
 */
export function todayYmdUtc(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

function ymdToUtcMs(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/**
 * Días restantes hasta la caducidad (0 = caduca hoy; negativo = ya caducado).
 * @param {string} emitidoYmd
 * @param {Date|string} [today]
 */
export function daysUntilSexualesCaduca(emitidoYmd, today = new Date()) {
  const todayStr =
    typeof today === "string" ? today.slice(0, 10) : todayYmdUtc(today);
  const caduca = sexualesCaducaYmd(emitidoYmd);
  return Math.round(
    (ymdToUtcMs(caduca) - ymdToUtcMs(todayStr)) / (24 * 60 * 60 * 1000),
  );
}

/**
 * Acción a tomar para un proveedor (idempotente vía flags / approved).
 * Prioridad: caducado > aviso7 > aviso30.
 *
 * @param {{
 *   emitidoAt?: string|null,
 *   approved?: boolean,
 *   aviso30At?: string|null,
 *   aviso7At?: string|null,
 *   today?: Date|string,
 * }} input
 * @returns {null | { kind: 'caducado'|'aviso7'|'aviso30', daysLeft: number, caducaYmd: string, emitidoYmd: string }}
 */
export function resolveSexualesExpiryAction(input = {}) {
  const emitidoYmd = normalizeEmitidoDate(input.emitidoAt);
  if (!emitidoYmd) return null;

  const daysLeft = daysUntilSexualesCaduca(emitidoYmd, input.today);
  const caducaYmd = sexualesCaducaYmd(emitidoYmd);
  const approved = input.approved === true;

  if (daysLeft <= 0) {
    if (!approved) return null;
    return { kind: "caducado", daysLeft, caducaYmd, emitidoYmd };
  }

  if (daysLeft <= 7 && !input.aviso7At) {
    return { kind: "aviso7", daysLeft, caducaYmd, emitidoYmd };
  }

  if (daysLeft <= 30 && !input.aviso30At) {
    return { kind: "aviso30", daysLeft, caducaYmd, emitidoYmd };
  }

  return null;
}

/**
 * Clasificación para listados de soporte (sin mutar estado).
 * @param {{ emitidoAt?: string|null, approved?: boolean, today?: Date|string }} input
 * @returns {'sin_fecha'|'caduca_en_30'|'caducado_hoy'|'ok'|null}
 */
export function classifySexualesForSupportDigest(input = {}) {
  if (input.approved !== true) return null;
  const emitidoYmd = normalizeEmitidoDate(input.emitidoAt);
  if (!emitidoYmd) return "sin_fecha";

  const daysLeft = daysUntilSexualesCaduca(emitidoYmd, input.today);
  if (daysLeft === 0) return "caducado_hoy";
  if (daysLeft > 0 && daysLeft <= 30) return "caduca_en_30";
  return "ok";
}

/**
 * Idioma de email a partir de idiomas del perfil.
 * @param {unknown} idiomas
 * @returns {'es'|'en'}
 */
export function resolveProviderEmailLang(idiomas) {
  const list = Array.isArray(idiomas) ? idiomas : [];
  const hit = list.some((x) => {
    const s = String(x || "").toLowerCase();
    return (
      s === "en" ||
      s === "english" ||
      s === "inglés" ||
      s === "ingles" ||
      s.startsWith("en-")
    );
  });
  return hit ? "en" : "es";
}

/** Destinatario de alertas a soporte/admin. */
export function resolveSupportNotificationEmail() {
  return (
    process.env.SUPPORT_NOTIFICATION_EMAIL ||
    process.env.ADMIN_EMAIL ||
    "soporte@homeandheart.es"
  );
}
