const NIF_CONTROL = "TRWAGMYFPDXBNJZSQVHLCKE";

/**
 * Normaliza NIF/NIE/CIF: mayúsculas, sin espacios ni guiones.
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeNifCif(value) {
  if (typeof value !== "string") return "";
  return value.trim().toUpperCase().replace(/[\s.-]/g, "");
}

function isValidNifNie(value) {
  // NIF: 8 dígitos + letra
  if (/^\d{8}[A-Z]$/.test(value)) {
    const num = Number.parseInt(value.slice(0, 8), 10);
    return NIF_CONTROL[num % 23] === value[8];
  }
  // NIE: X/Y/Z + 7 dígitos + letra
  if (/^[XYZ]\d{7}[A-Z]$/.test(value)) {
    const map = { X: "0", Y: "1", Z: "2" };
    const num = Number.parseInt(`${map[value[0]]}${value.slice(1, 8)}`, 10);
    return NIF_CONTROL[num % 23] === value[8];
  }
  return false;
}

function isValidCif(value) {
  // Letra entidad + 7 dígitos + control (dígito o letra)
  if (!/^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/.test(value)) return false;

  const digits = value.slice(1, 8);
  let sumEven = 0;
  let sumOdd = 0;
  for (let i = 0; i < digits.length; i += 1) {
    const n = Number(digits[i]);
    if (i % 2 === 0) {
      const doubled = n * 2;
      sumOdd += Math.floor(doubled / 10) + (doubled % 10);
    } else {
      sumEven += n;
    }
  }
  const control = (10 - ((sumEven + sumOdd) % 10)) % 10;
  const controlChar = value[8];
  const letterControl = "JABCDEFGHI"[control];

  // Algunas letras de CIF usan solo dígito, otras letra, otras ambas.
  const letterOnly = "PQRSNW".includes(value[0]);
  const digitOnly = "ABEH".includes(value[0]);
  if (letterOnly) return controlChar === letterControl;
  if (digitOnly) return controlChar === String(control);
  return controlChar === String(control) || controlChar === letterControl;
}

/**
 * Validación básica de NIF / NIE / CIF español.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidSpanishNifCif(value) {
  const normalized = normalizeNifCif(value);
  if (!normalized) return false;
  return isValidNifNie(normalized) || isValidCif(normalized);
}

/**
 * Error inline del campo NIF/CIF (solo tras blur o con ≥9 caracteres).
 * @param {unknown} value
 * @param {{ blurred?: boolean }} [opts]
 * @returns {"empty" | "invalid" | null}
 */
export function getNifCifInlineError(value, opts = {}) {
  const blurred = opts.blurred === true;
  const normalized = normalizeNifCif(value);

  if (!normalized) {
    return blurred ? "empty" : null;
  }
  if (isValidSpanishNifCif(normalized)) {
    return null;
  }
  if (blurred || normalized.length >= 9) {
    return "invalid";
  }
  return null;
}
