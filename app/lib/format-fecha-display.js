/**
 * Fecha legible según idioma (mesesCortos de i18n), p. ej. "14 dic 2026".
 * @param {string | null | undefined} dateStr YYYY-MM-DD
 * @param {{ reservar?: { mesesCortos?: string[] } } | null} [t]
 */
export function formatFechaDisplay(dateStr, t) {
  if (!dateStr) return "—";
  const [y, m, d] = String(dateStr).split("-").map(Number);
  if (!y || !m || !d) return "—";
  const months = t?.reservar?.mesesCortos?.length
    ? t.reservar.mesesCortos
    : [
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
  return `${d} ${months[m - 1]} ${y}`;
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
