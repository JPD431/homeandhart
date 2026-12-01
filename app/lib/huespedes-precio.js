/**
 * Precio por unidad (alojamiento / niñera / mascotas):
 * capacidad_maxima + huespedes_incluidos + precio_huesped_extra
 * (nombres históricos; semántica = unidades según vertical).
 *
 * NULL / precio_huesped_extra 0 = precio plano (retrocompatible).
 *
 * Cálculo reserva (Paso 2): activo en alojamiento, ninos y mascotas
 * cuando el servicio tiene el modelo configurado.
 */

import {
  legacyModalidadForVertical,
  MODALIDAD_COBRO_VALUES,
} from "@/app/lib/modalidad-cobro";

export const VERTICALES_UNIDADES_PRECIO = ["alojamiento", "ninos", "mascotas"];

/** Copy / etiquetas por vertical (UI + anuncio + desglose). */
export const UNIDADES_PRECIO_COPY = {
  alojamiento: {
    unitSingular: "huésped",
    unitPlural: "huéspedes",
    priceUnit: "noche",
    incluidoSingular: "incluido",
    incluidoPlural: "incluidos",
    title: "Capacidad y precio por huésped",
    selectorLabel: "Huéspedes",
    maxLabel: "Capacidad máxima de huéspedes",
    incluidosLabel: "Incluidos en el precio base",
    extraLabel: "Precio por huésped adicional (€)",
    maxGteIncluidos:
      "La capacidad máxima debe ser mayor o igual que los huéspedes incluidos en el precio.",
    incluidosRequired:
      "Indica cuántos huéspedes incluye el precio base.",
    extraNegativo:
      "El precio por huésped adicional no puede ser negativo.",
    cantidadInvalida: "El número de huéspedes no es válido.",
    minUno: "Debe haber al menos 1 huésped.",
    maxExcedido: (max) =>
      `Este alojamiento admite un máximo de ${max} huésped${max === 1 ? "" : "es"}.`,
  },
  ninos: {
    unitSingular: "niño",
    unitPlural: "niños",
    priceUnit: "hora",
    incluidoSingular: "incluido",
    incluidoPlural: "incluidos",
    title: "Capacidad y precio por niño",
    selectorLabel: "Niños",
    maxLabel: "Máximo de niños",
    incluidosLabel: "Niños incluidos en el precio base",
    extraLabel: "Precio por niño adicional (€/hora)",
    maxGteIncluidos:
      "El máximo de niños debe ser mayor o igual que los niños incluidos en el precio.",
    incluidosRequired: "Indica cuántos niños incluye el precio base.",
    extraNegativo: "El precio por niño adicional no puede ser negativo.",
    cantidadInvalida: "El número de niños no es válido.",
    minUno: "Debe haber al menos 1 niño.",
    maxExcedido: (max) =>
      `Este servicio admite un máximo de ${max} niño${max === 1 ? "" : "s"}.`,
  },
  mascotas: {
    unitSingular: "mascota",
    unitPlural: "mascotas",
    priceUnit: "día",
    incluidoSingular: "incluida",
    incluidoPlural: "incluidas",
    title: "Capacidad y precio por mascota",
    selectorLabel: "Mascotas",
    maxLabel: "Máximo de mascotas",
    incluidosLabel: "Mascotas incluidas en el precio base",
    extraLabel: "Precio por mascota adicional (€/día)",
    maxGteIncluidos:
      "El máximo de mascotas debe ser mayor o igual que las mascotas incluidas en el precio.",
    incluidosRequired: "Indica cuántas mascotas incluye el precio base.",
    extraNegativo: "El precio por mascota adicional no puede ser negativo.",
    cantidadInvalida: "El número de mascotas no es válido.",
    minUno: "Debe haber al menos 1 mascota.",
    maxExcedido: (max) =>
      `Este servicio admite un máximo de ${max} mascota${max === 1 ? "" : "s"}.`,
  },
};

export function supportsUnidadesPrecio(vertical) {
  return VERTICALES_UNIDADES_PRECIO.includes(vertical);
}

/**
 * @param {string} vertical
 * @param {string|null} [modalidadCobro] — si ninos/mascotas, adapta €/hora|día|medio día
 */
export function getUnidadesPrecioCopy(vertical, modalidadCobro = null) {
  const base =
    UNIDADES_PRECIO_COPY[vertical] ?? UNIDADES_PRECIO_COPY.alojamiento;
  if (vertical !== "ninos" && vertical !== "mascotas") return base;

  const resolved =
    modalidadCobro || legacyModalidadForVertical(vertical) || "dia";
  let unit = base.priceUnit;
  if (resolved === "hora") unit = "hora";
  else if (resolved === "medio_dia") unit = "medio día";
  else unit = "día";

  return {
    ...base,
    priceUnit: unit,
    extraLabel: `Precio por ${base.unitSingular} adicional (€/${unit})`,
  };
}

/**
 * True si el servicio tiene el modelo base + suplemento por unidad extra.
 * Sin modelo → precio base plano × tiempo (la comisión cliente se aplica aparte por vertical).
 */
export function serviceHasHuespedesModelo(svc) {
  if (!svc || !supportsUnidadesPrecio(svc.vertical)) return false;

  const max = Number(svc.capacidad_maxima);
  const incluidos = Number(svc.huespedes_incluidos);
  const extra = Number(svc.precio_huesped_extra);

  return (
    Number.isFinite(max) &&
    max > 0 &&
    Number.isFinite(incluidos) &&
    incluidos > 0 &&
    Number.isFinite(extra) &&
    extra > 0
  );
}

/** Capacidad configurada (máx + incluidos), con o sin suplemento legacy. */
export function serviceHasCapacidadUnidades(svc) {
  if (!svc || !supportsUnidadesPrecio(svc.vertical)) return false;
  const max = Number(svc.capacidad_maxima);
  const incluidos = Number(svc.huespedes_incluidos);
  return (
    Number.isFinite(max) &&
    max > 0 &&
    Number.isFinite(incluidos) &&
    incluidos > 0
  );
}

/**
 * Mostrar selector de niños/mascotas en reserva:
 * modelo legacy completo, o capacidad + suplemento en alguna modalidad.
 */
export function serviceNeedsUnidadesSelector(svc) {
  if (serviceHasHuespedesModelo(svc)) return true;
  if (!serviceHasCapacidadUnidades(svc)) return false;
  const rows = Array.isArray(svc?.modalidades) ? svc.modalidades : [];
  return rows.some((r) => Number(r?.suplemento_extra) > 0);
}

/**
 * Suplemento € por periodo (noche/hora/día) por unidades por encima de las incluidas.
 * Sin modelo → 0 (no altera el precio).
 */
export function getHuespedesSuplementoPorNoche(svc, numHuespedes) {
  if (!serviceHasHuespedesModelo(svc)) return 0;

  const incluidos = Math.floor(Number(svc.huespedes_incluidos));
  const extra = Number(svc.precio_huesped_extra);
  const n = resolveNumHuespedesValue(svc, numHuespedes);
  if (n == null) return 0;

  return Math.max(0, n - incluidos) * extra;
}

/** Alias semántico: suplemento por periodo de cobro de la vertical. */
export const getUnidadesSuplementoPorPeriodo = getHuespedesSuplementoPorNoche;

/**
 * Valor entero de unidades a usar en precio (default = incluidos).
 * No valida capacidad; usar validateNumHuespedesParaReserva en servidor.
 */
export function resolveNumHuespedesValue(svc, numHuespedes) {
  if (!serviceHasHuespedesModelo(svc) && !serviceHasCapacidadUnidades(svc)) {
    return null;
  }

  const incluidos = Math.floor(Number(svc.huespedes_incluidos));
  if (numHuespedes == null || numHuespedes === "") return incluidos;

  const n = Number(numHuespedes);
  if (!Number.isFinite(n)) return incluidos;
  return Math.floor(n);
}

/**
 * Valida cantidad elegida (num_huespedes) para un servicio con modelo.
 * Reutiliza bookings.num_huespedes para huéspedes/niños/mascotas.
 * @returns {{ ok: true, num: number|null } | { ok: false, error: string }}
 */
export function validateNumHuespedesParaReserva(svc, numHuespedes) {
  if (!serviceHasHuespedesModelo(svc) && !serviceHasCapacidadUnidades(svc)) {
    return { ok: true, num: null };
  }

  const copy = getUnidadesPrecioCopy(svc.vertical);
  const max = Math.floor(Number(svc.capacidad_maxima));
  const incluidos = Math.floor(Number(svc.huespedes_incluidos));

  let n;
  if (numHuespedes == null || numHuespedes === "") {
    n = incluidos;
  } else {
    n = Number(numHuespedes);
    if (!Number.isFinite(n) || Math.floor(n) !== n) {
      return { ok: false, error: copy.cantidadInvalida };
    }
    n = Math.floor(n);
  }

  if (n < 1) {
    return { ok: false, error: copy.minUno };
  }
  if (n > max) {
    return { ok: false, error: copy.maxExcedido(max) };
  }

  return { ok: true, num: n };
}

/**
 * Desglose legible para el cliente, ej.
 * "1 niño incluido · +2 niños × 8€ = +16€/hora"
 * "1 mascota incluida · +1 mascota × 5€ = +5€/día"
 * "1 niño incluido · +1 niño × 2.95€ = +2.95€/medio día"
 *
 * Con service_modalidades: usa suplemento_extra y unidad de la modalidad elegida
 * (no services.precio_huesped_extra ni la unidad legacy "hora").
 *
 * @param {object} svc
 * @param {number|null|undefined} numHuespedes
 * @param {string|null|undefined} [modalidadCobro] — hora | dia | medio_dia
 */
export function formatHuespedesPrecioDesglose(
  svc,
  numHuespedes,
  modalidadCobro = null,
) {
  if (!svc || !supportsUnidadesPrecio(svc.vertical)) return null;
  if (!serviceHasHuespedesModelo(svc) && !serviceHasCapacidadUnidades(svc)) {
    return null;
  }

  const rows = Array.isArray(svc.modalidades) ? svc.modalidades : [];
  let resolvedModalidad = null;
  let modalidadRow = null;

  if (rows.length > 0 && (svc.vertical === "ninos" || svc.vertical === "mascotas")) {
    const requested =
      typeof modalidadCobro === "string" &&
      MODALIDAD_COBRO_VALUES.includes(modalidadCobro)
        ? modalidadCobro
        : null;
    if (requested) {
      modalidadRow = rows.find((r) => r.modalidad === requested) ?? null;
      if (modalidadRow) resolvedModalidad = requested;
    } else if (rows.length === 1) {
      modalidadRow = rows[0];
      resolvedModalidad = rows[0].modalidad;
    }
  }

  const copy = getUnidadesPrecioCopy(svc.vertical, resolvedModalidad);
  const incluidos = Math.floor(Number(svc.huespedes_incluidos));
  if (!Number.isFinite(incluidos) || incluidos <= 0) return null;

  // Preferir suplemento de la modalidad elegida; legacy solo si no hay fila de modalidad.
  let extra = 0;
  if (modalidadRow) {
    extra = Number(modalidadRow.suplemento_extra) || 0;
  } else if (serviceHasHuespedesModelo(svc)) {
    extra = Number(svc.precio_huesped_extra) || 0;
  } else {
    // Capacidad sin modalidad resuelta (p. ej. 2+ modalidades sin elegir): solo "incluidos".
    extra = 0;
  }

  const n = resolveNumHuespedesValue(svc, numHuespedes) ?? incluidos;
  const extras = Math.max(0, n - incluidos);
  const inclWord = incluidos === 1 ? copy.unitSingular : copy.unitPlural;
  const inclAdj = incluidos === 1 ? copy.incluidoSingular : copy.incluidoPlural;
  const inclLabel = `${incluidos} ${inclWord} ${inclAdj}`;

  if (extras === 0 || extra <= 0) return inclLabel;

  const euro =
    Number.isInteger(extra) ? String(extra) : extra.toFixed(2).replace(/\.?0+$/, "");
  const suplemento = Math.round(extras * extra * 100) / 100;
  const suplStr = Number.isInteger(suplemento)
    ? String(suplemento)
    : suplemento.toFixed(2).replace(/\.?0+$/, "");
  const extraWord = extras === 1 ? copy.unitSingular : copy.unitPlural;

  return `${inclLabel} · +${extras} ${extraWord} × ${euro}€ = +${suplStr}€/${copy.priceUnit}`;
}

/**
 * @param {object|null|undefined} row — fila services
 */
export function parseHuespedesPrecioFromDb(row) {
  const maxRaw = row?.capacidad_maxima;
  const incRaw = row?.huespedes_incluidos;
  const extraRaw = row?.precio_huesped_extra;

  let capacidad_maxima = "";
  if (maxRaw != null && maxRaw !== "") {
    const n = Number(maxRaw);
    if (Number.isFinite(n) && n > 0) capacidad_maxima = String(Math.floor(n));
  } else if (row?.vertical === "alojamiento" || row?.vertical == null) {
    // Fallback visual solo alojamiento (capacidad.personas jsonb)
    const personas = row?.capacidad?.personas;
    if (personas != null && personas !== "") {
      const n = Number(personas);
      if (Number.isFinite(n) && n > 0) capacidad_maxima = String(Math.floor(n));
    }
  }

  let huespedes_incluidos = "";
  if (incRaw != null && incRaw !== "") {
    const n = Number(incRaw);
    if (Number.isFinite(n) && n > 0) huespedes_incluidos = String(Math.floor(n));
  }

  let precio_huesped_extra = "";
  if (extraRaw != null && extraRaw !== "") {
    const n = Number(extraRaw);
    if (Number.isFinite(n) && n >= 0) {
      precio_huesped_extra = String(n);
    }
  }

  return {
    capacidad_maxima,
    huespedes_incluidos,
    precio_huesped_extra,
  };
}

/**
 * Serializa para INSERT/UPDATE en services (alojamiento, ninos, mascotas).
 * Otras verticales → NULL.
 */
export function serializeHuespedesPrecioForDb(details, vertical) {
  if (!supportsUnidadesPrecio(vertical)) {
    return {
      capacidad_maxima: null,
      huespedes_incluidos: null,
      precio_huesped_extra: null,
    };
  }

  const max = parseOptionalPositiveInt(details?.capacidad_maxima);
  const incluidos = parseOptionalPositiveInt(details?.huespedes_incluidos);
  const extra = parseOptionalNonNegativeNumber(details?.precio_huesped_extra);

  return {
    capacidad_maxima: max,
    huespedes_incluidos: incluidos,
    precio_huesped_extra: extra,
  };
}

function parseOptionalPositiveInt(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.floor(n);
}

function parseOptionalNonNegativeNumber(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  if (n === 0) return null; // 0 = sin suplemento → guardar NULL
  return Math.round(n * 100) / 100;
}

/**
 * Validación de formulario (alojamiento / ninos / mascotas).
 * @returns {string|null} mensaje de error o null si OK
 */
export function validateHuespedesPrecio(details, vertical) {
  if (!supportsUnidadesPrecio(vertical)) return null;

  const copy = getUnidadesPrecioCopy(vertical);
  const max = parseOptionalPositiveInt(details?.capacidad_maxima);
  const incluidos = parseOptionalPositiveInt(details?.huespedes_incluidos);
  const extraRaw = details?.precio_huesped_extra;

  if (extraRaw != null && extraRaw !== "") {
    const n = Number(extraRaw);
    if (!Number.isFinite(n) || n < 0) {
      return copy.extraNegativo;
    }
  }

  if (max != null && incluidos != null && max < incluidos) {
    return copy.maxGteIncluidos;
  }

  if (
    incluidos == null &&
    max != null &&
    extraRaw != null &&
    extraRaw !== "" &&
    Number(extraRaw) > 0
  ) {
    return copy.incluidosRequired;
  }

  return null;
}

/**
 * Texto informativo para el anuncio (sin afectar precio de reserva en ninos/mascotas aún).
 * @param {object} service
 * @returns {string|null}
 */
const UNIDADES_PRECIO_EN = {
  alojamiento: { singular: "guest", plural: "guests", unit: "night" },
  ninos: { singular: "child", plural: "children", unit: "hour" },
  mascotas: { singular: "pet", plural: "pets", unit: "day" },
};

const PRICE_UNIT_EN = { hora: "hour", dia: "day", medio_dia: "half day" };

export function formatHuespedesPrecioInfo(service, lang = "es") {
  const vertical = service?.vertical || "alojamiento";
  if (!supportsUnidadesPrecio(vertical)) return null;

  const modalidad =
    vertical === "ninos" || vertical === "mascotas"
      ? legacyModalidadForVertical(vertical)
      : null;
  const copy = getUnidadesPrecioCopy(vertical, modalidad);
  const max =
    service?.capacidad_maxima != null
      ? Number(service.capacidad_maxima)
      : null;
  const incluidos =
    service?.huespedes_incluidos != null
      ? Number(service.huespedes_incluidos)
      : null;
  const extra =
    service?.precio_huesped_extra != null
      ? Number(service.precio_huesped_extra)
      : null;

  const hasMax = Number.isFinite(max) && max > 0;
  const hasInc = Number.isFinite(incluidos) && incluidos > 0;
  const hasExtra = Number.isFinite(extra) && extra > 0;

  if (!hasMax && !hasInc && !hasExtra) return null;

  const en = lang === "en";
  const enCopy = UNIDADES_PRECIO_EN[vertical] ?? UNIDADES_PRECIO_EN.alojamiento;
  const unitSingular = en ? enCopy.singular : copy.unitSingular;
  const unitPlural = en ? enCopy.plural : copy.unitPlural;
  const priceUnit = en
    ? (PRICE_UNIT_EN[modalidad] ?? enCopy.unit)
    : copy.priceUnit;

  const parts = [];
  if (hasMax) {
    const n = Math.floor(max);
    const word = n === 1 ? unitSingular : unitPlural;
    parts.push(en ? `Up to ${n} ${word}` : `Hasta ${n} ${word}`);
  }
  if (hasInc) {
    parts.push(`${en ? "includes" : "incluye"} ${Math.floor(incluidos)}`);
  }
  if (hasExtra) {
    const euro =
      Number.isInteger(extra) ? String(extra) : extra.toFixed(2).replace(/\.?0+$/, "");
    parts.push(
      en
        ? `+${euro}€/${priceUnit} per extra ${unitSingular}`
        : `+${euro}€/${priceUnit} por ${unitSingular} adicional`,
    );
  }

  return parts.join(" · ");
}
