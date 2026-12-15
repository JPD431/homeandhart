/**
 * Fecha legible según idioma (mesesCortos de i18n), p. ej. "14 dic 2026".
 * No usa new Date() sobre YYYY-MM-DD (evita desfases de zona horaria).
 */

export const MESES_CORTOS_ES = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];

export const MESES_CORTOS_EN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/**
 * Objeto mínimo compatible con formatFechaDisplay a partir del idioma del destinatario.
 * @param {"es" | "en" | string | null | undefined} [lang]
 */
export function tReservarFromLang(lang) {
  return {
    reservar: {
      mesesCortos: lang === "en" ? MESES_CORTOS_EN : MESES_CORTOS_ES,
    },
  };
}

/**
 * @param {string | null | undefined} dateStr YYYY-MM-DD
 * @param {{ reservar?: { mesesCortos?: string[] } } | null} [t]
 */
export function formatFechaDisplay(dateStr, t) {
  if (!dateStr) return "—";
  const [y, m, d] = String(dateStr).split("-").map(Number);
  if (!y || !m || !d) return "—";
  const months = t?.reservar?.mesesCortos?.length
    ? t.reservar.mesesCortos
    : MESES_CORTOS_ES;
  return `${d} ${months[m - 1]} ${y}`;
}

/**
 * Versión servidor/correo: meses en español por defecto; inglés si lang === "en".
 * @param {string | null | undefined} dateStr
 * @param {"es" | "en" | string | null | undefined} [lang]
 */
export function formatFechaDisplayLang(dateStr, lang = "es") {
  return formatFechaDisplay(dateStr, tReservarFromLang(lang));
}

/**
 * Rango de fechas para el resumen de checkout.
 * Ej.: "14 dic 2026 → 17 dic 2026"
 * Con horas: "14 dic 2026, 10:00 → 17 dic 2026, 12:00"
 * Sin hora suelta ni separador "·".
 *
 * @param {string | null | undefined} inicio
 * @param {string | null | undefined} fin
 * @param {{ horaInicio?: string | null, horaFin?: string | null }} [opts]
 * @param {{ reservar?: { mesesCortos?: string[], seleccionaFechas?: string } } | null} [t]
 */
export function formatFechasYHorasDisplay(inicio, fin, opts = {}, t) {
  if (!inicio) return "";

  const horaInicio =
    typeof opts.horaInicio === "string" ? opts.horaInicio.trim() : "";
  const horaFin =
    typeof opts.horaFin === "string" ? opts.horaFin.trim() : "";

  function part(dateStr, hora) {
    const label = formatFechaDisplay(dateStr, t);
    return hora ? `${label}, ${hora}` : label;
  }

  const start = part(inicio, horaInicio);
  if (!fin || fin === inicio) {
    return start;
  }
  return `${start} → ${part(fin, horaFin)}`;
}

/**
 * Rango compacto para UI de fechas (usa guion largo).
 * @param {string | null | undefined} inicio
 * @param {string | null | undefined} fin
 * @param {{ reservar?: { mesesCortos?: string[], seleccionaFechas?: string } } | null} [t]
 */
export function formatFechasRango(inicio, fin, t) {
  if (!inicio) return t?.reservar?.seleccionaFechas ?? "Selecciona fechas";
  const finStr =
    fin && fin !== inicio ? ` – ${formatFechaDisplay(fin, t)}` : "";
  return `${formatFechaDisplay(inicio, t)}${finStr}`;
}

/**
 * Rango legible para correos / servidor (no depende de i18n del cliente).
 * fecha_fin vacía o igual a fecha_inicio → solo la fecha de inicio.
 *
 * @param {string | null | undefined} inicio
 * @param {string | null | undefined} fin
 * @param {"es" | "en" | string | null | undefined} [lang]
 * @param {string} [separator]
 */
export function formatFechasRangoLang(
  inicio,
  fin,
  lang = "es",
  separator = " – ",
) {
  if (!inicio) return "—";
  const start = formatFechaDisplayLang(inicio, lang);
  if (!fin || fin === inicio) return start;
  return `${start}${separator}${formatFechaDisplayLang(fin, lang)}`;
}
