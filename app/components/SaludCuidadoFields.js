"use client";

import Link from "next/link";
import { BRAND } from "@/app/components/brand";
import { LEGAL_DOC_PATHS } from "@/app/lib/legal-versions";
import {
  SALUD_FIELD_LIMITS,
  saludCuidadoHasData,
} from "@/app/lib/salud-cuidado";

const PRIMARY = BRAND.primary;

const FIELD_KEYS = [
  { key: "alergias", limit: SALUD_FIELD_LIMITS.alergias, rows: 2 },
  { key: "medicacion", limit: SALUD_FIELD_LIMITS.medicacion, rows: 2 },
  {
    key: "situacion_urgencia",
    limit: SALUD_FIELD_LIMITS.situacion_urgencia,
    rows: 2,
  },
  { key: "alimentacion", limit: SALUD_FIELD_LIMITS.alimentacion, rows: 2 },
  {
    key: "necesidades_especiales",
    limit: SALUD_FIELD_LIMITS.necesidades_especiales,
    rows: 2,
  },
];

/**
 * Sección opcional de datos de cuidado (solo vertical niñera).
 * @param {{
 *   value: Record<string, string>,
 *   onChange: (next: Record<string, string>) => void,
 *   consentimiento: boolean,
 *   onConsentimiento: (v: boolean) => void,
 *   legitimacion: boolean,
 *   onLegitimacion: (v: boolean) => void,
 *   t: Record<string, unknown>,
 *   lang?: string,
 * }} props
 */
export default function SaludCuidadoFields({
  value,
  onChange,
  consentimiento,
  onConsentimiento,
  legitimacion,
  onLegitimacion,
  t,
  lang = "es",
}) {
  const sc = t?.saludCuidado || {};
  const hasData = saludCuidadoHasData(value);
  const privacidadHref =
    lang === "en"
      ? `/en${LEGAL_DOC_PATHS.privacidad}`
      : `/es${LEGAL_DOC_PATHS.privacidad}`;

  function setField(key, nextVal) {
    onChange({ ...value, [key]: nextVal });
  }

  const inputClass =
    "w-full rounded-lg border px-3 py-2 text-[12px] text-[#1a1a1a] outline-none focus:ring-2 focus:ring-[#1d4f91]/20";

  return (
    <section
      className="mt-4 rounded-lg border px-3 py-3"
      style={{ borderColor: BRAND.border, backgroundColor: "#fff" }}
      data-testid="salud-cuidado-fields"
    >
      <h3 className="m-0 text-[13px] font-semibold text-[#1a1a1a]">
        {sc.titulo || "Datos de cuidado (opcional)"}
      </h3>
      <p className="mt-1 text-[12px] leading-snug text-[#5c5c5c]">
        {sc.ayuda ||
          "Solo lo imprescindible para cuidar con seguridad. Todo es opcional."}
      </p>

      <div className="mt-3 flex flex-col gap-3">
        {FIELD_KEYS.map(({ key, limit, rows }) => (
          <div key={key}>
            <label
              htmlFor={`salud-${key}`}
              className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-[#6b6b6b]"
            >
              {sc[`label_${key}`] || key}
            </label>
            <textarea
              id={`salud-${key}`}
              rows={rows}
              maxLength={limit}
              value={value?.[key] || ""}
              onChange={(e) => setField(key, e.target.value)}
              className={`${inputClass} resize-y`}
              style={{ borderColor: BRAND.border }}
            />
          </div>
        ))}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="salud-contacto-nombre"
              className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-[#6b6b6b]"
            >
              {sc.label_contacto_emergencia_nombre ||
                "Contacto de emergencia (nombre)"}
            </label>
            <input
              id="salud-contacto-nombre"
              type="text"
              maxLength={SALUD_FIELD_LIMITS.contacto_emergencia_nombre}
              value={value?.contacto_emergencia_nombre || ""}
              onChange={(e) =>
                setField("contacto_emergencia_nombre", e.target.value)
              }
              className={inputClass}
              style={{ borderColor: BRAND.border }}
            />
          </div>
          <div>
            <label
              htmlFor="salud-contacto-telefono"
              className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-[#6b6b6b]"
            >
              {sc.label_contacto_emergencia_telefono ||
                "Contacto de emergencia (teléfono)"}
            </label>
            <input
              id="salud-contacto-telefono"
              type="tel"
              maxLength={SALUD_FIELD_LIMITS.contacto_emergencia_telefono}
              value={value?.contacto_emergencia_telefono || ""}
              onChange={(e) =>
                setField("contacto_emergencia_telefono", e.target.value)
              }
              className={inputClass}
              style={{ borderColor: BRAND.border }}
            />
          </div>
        </div>
      </div>

      {hasData ? (
        <div className="mt-4 flex flex-col gap-3">
          <label className="flex cursor-pointer items-start gap-2 text-[12px] leading-relaxed text-[#444]">
            <input
              type="checkbox"
              checked={consentimiento}
              onChange={(e) => onConsentimiento(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0"
              data-testid="salud-consentimiento"
            />
            <span>
              {sc.consentimiento ||
                "Consiento expresamente que Home & Heart trate los datos de salud y necesidades de cuidado que facilito, con la única finalidad de gestionar este servicio y compartirlos con el cuidador. Puedo retirar este consentimiento en cualquier momento."}
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2 text-[12px] leading-relaxed text-[#444]">
            <input
              type="checkbox"
              checked={legitimacion}
              onChange={(e) => onLegitimacion(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0"
              data-testid="salud-legitimacion"
            />
            <span>
              {sc.legitimacionA ||
                "Declaro que estoy legitimado para facilitar los datos de la persona a la que se prestará el cuidado (por ser su representante legal o contar con su autorización) y que la he informado de la "}
              <Link
                href={privacidadHref}
                target="_blank"
                style={{ color: PRIMARY, textDecoration: "underline" }}
                onClick={(e) => e.stopPropagation()}
              >
                {sc.legitimacionLink || "Política de privacidad"}
              </Link>
              {sc.legitimacionB || "."}
            </span>
          </label>
          {!consentimiento || !legitimacion ? (
            <p
              className="m-0 text-[12px] leading-snug text-[#b42318]"
              data-testid="salud-casillas-aviso"
            >
              {sc.casillasRequeridas ||
                "Si facilitas datos de cuidado, debes marcar ambas casillas antes de pagar."}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/**
 * ¿Listo para pagar respecto a salud?
 * Vacío → ok. Con datos → ambas casillas.
 */
export function saludCuidadoReady(value, consentimiento, legitimacion) {
  if (!saludCuidadoHasData(value)) return true;
  return consentimiento === true && legitimacion === true;
}

/**
 * Payload para POST /api/bookings/complete (omitir si vacío).
 */
export function saludCuidadoPayload(value, consentimiento, legitimacion) {
  if (!saludCuidadoHasData(value)) return null;
  return {
    alergias: value?.alergias || "",
    medicacion: value?.medicacion || "",
    situacion_urgencia: value?.situacion_urgencia || "",
    alimentacion: value?.alimentacion || "",
    necesidades_especiales: value?.necesidades_especiales || "",
    contacto_emergencia_nombre: value?.contacto_emergencia_nombre || "",
    contacto_emergencia_telefono: value?.contacto_emergencia_telefono || "",
    consentimiento: consentimiento === true,
    legitimacion: legitimacion === true,
  };
}

export const EMPTY_SALUD_CUIDADO = Object.freeze({
  alergias: "",
  medicacion: "",
  situacion_urgencia: "",
  alimentacion: "",
  necesidades_especiales: "",
  contacto_emergencia_nombre: "",
  contacto_emergencia_telefono: "",
});
