"use client";

import Link from "@/app/components/LocaleLink";
import { LEGAL_DOC_PATHS } from "@/app/lib/legal-versions";
import { BRAND } from "@/app/components/brand";

const PRIMARY = BRAND.primary;

/**
 * Casillas de consentimiento (registro + reaceptación legal).
 * mode="reaceptacion": solo Condiciones/cancelaciones (aceptar) y Privacidad (he leído).
 *
 * @param {{
 *   t: Record<string, string>,
 *   mode?: "registro" | "reaceptacion",
 *   mayorEdad: boolean,
 *   onMayorEdad: (v: boolean) => void,
 *   condiciones: boolean,
 *   onCondiciones: (v: boolean) => void,
 *   privacidad: boolean,
 *   onPrivacidad: (v: boolean) => void,
 *   intermediacion: boolean,
 *   onIntermediacion: (v: boolean) => void,
 *   marketingEmail: boolean,
 *   onMarketingEmail: (v: boolean) => void,
 *   errorField?: string,
 *   idPrefix?: string,
 * }} props
 */
export default function RegistrationConsentsFields({
  t,
  mode = "registro",
  mayorEdad,
  onMayorEdad,
  condiciones,
  onCondiciones,
  privacidad,
  onPrivacidad,
  intermediacion,
  onIntermediacion,
  marketingEmail,
  onMarketingEmail,
  errorField = "",
  idPrefix = "reg",
}) {
  const isReaceptacion = mode === "reaceptacion";

  return (
    <div className="flex flex-col gap-3">
      {!isReaceptacion && (
        <ConsentCheckbox
          id={`${idPrefix}-mayor-edad`}
          checked={mayorEdad}
          onChange={onMayorEdad}
          required
          errorField={errorField}
          fieldKey="mayor_edad"
        >
          {t.consentMayorEdad}
        </ConsentCheckbox>
      )}

      <ConsentCheckbox
        id={`${idPrefix}-condiciones`}
        checked={condiciones}
        onChange={onCondiciones}
        required
        errorField={errorField}
        fieldKey="terminos_cancelaciones"
      >
        {isReaceptacion ? (
          <>
            {t.consentNuevaVersionA}
            <Link
              href={LEGAL_DOC_PATHS.terminos}
              target="_blank"
              style={{ color: PRIMARY, textDecoration: "underline" }}
            >
              {t.consentNuevaVersionLinkTerminos}
            </Link>
            {t.consentNuevaVersionC}
            {t.consentNuevaVersionCancelA}
            <Link
              href={LEGAL_DOC_PATHS.cancelaciones}
              target="_blank"
              style={{ color: PRIMARY, textDecoration: "underline" }}
            >
              {t.consentNuevaVersionCancelLink}
            </Link>
            {t.consentNuevaVersionCancelC}
          </>
        ) : (
          <>
            {t.consentCondicionesA}
            <Link
              href={LEGAL_DOC_PATHS.terminos}
              target="_blank"
              style={{ color: PRIMARY, textDecoration: "underline" }}
            >
              {t.consentCondicionesLinkTerminos}
            </Link>
            {t.consentCondicionesB}
            <Link
              href={LEGAL_DOC_PATHS.cancelaciones}
              target="_blank"
              style={{ color: PRIMARY, textDecoration: "underline" }}
            >
              {t.consentCondicionesLinkCancelaciones}
            </Link>
            {t.consentCondicionesC}
          </>
        )}
      </ConsentCheckbox>

      <ConsentCheckbox
        id={`${idPrefix}-privacidad`}
        checked={privacidad}
        onChange={onPrivacidad}
        required
        errorField={errorField}
        fieldKey="privacidad"
      >
        {t.consentPrivacidadA}
        <Link
          href={LEGAL_DOC_PATHS.privacidad}
          target="_blank"
          style={{ color: PRIMARY, textDecoration: "underline" }}
        >
          {t.consentPrivacidadLink}
        </Link>
        {isReaceptacion ? "." : t.consentPrivacidadB}
      </ConsentCheckbox>

      {!isReaceptacion && (
        <>
          <ConsentCheckbox
            id={`${idPrefix}-intermediacion`}
            checked={intermediacion}
            onChange={onIntermediacion}
            required
            errorField={errorField}
            fieldKey="intermediacion"
          >
            {t.consentIntermediacion}
          </ConsentCheckbox>

          <ConsentCheckbox
            id={`${idPrefix}-marketing-email`}
            checked={marketingEmail}
            onChange={onMarketingEmail}
          >
            {t.consentMarketingEmail}
          </ConsentCheckbox>
        </>
      )}
    </div>
  );
}

function ConsentCheckbox({
  id,
  checked,
  onChange,
  children,
  required = false,
  errorField = "",
  fieldKey = "",
}) {
  const showError =
    required && fieldKey && errorField === fieldKey;

  return (
    <label
      htmlFor={id}
      className="flex min-h-[44px] cursor-pointer items-start gap-3"
    >
      <input
        type="checkbox"
        id={id}
        aria-required={required ? "true" : undefined}
        aria-describedby={showError ? "registro-error" : undefined}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 h-5 w-5 shrink-0 cursor-pointer"
        required={required}
      />
      <span style={{ fontSize: 11, color: "#666", lineHeight: 1.6 }}>
        {children}
      </span>
    </label>
  );
}
