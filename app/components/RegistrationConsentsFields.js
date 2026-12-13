"use client";

import Link from "@/app/components/LocaleLink";
import { LEGAL_DOC_PATHS } from "@/app/lib/legal-versions";
import { BRAND } from "@/app/components/brand";

const PRIMARY = BRAND.primary;

/**
 * Tres casillas unificadas (registro + reaceptación legal).
 * (a)+(b) obligatorias, (c) opcional. Sin marcar por defecto (estado del padre).
 *
 * @param {{
 *   t: Record<string, string>,
 *   condicionesUso: boolean,
 *   onCondicionesUso: (v: boolean) => void,
 *   privacidad: boolean,
 *   onPrivacidad: (v: boolean) => void,
 *   marketingEmail: boolean,
 *   onMarketingEmail: (v: boolean) => void,
 *   errorField?: string,
 *   idPrefix?: string,
 * }} props
 */
export default function RegistrationConsentsFields({
  t,
  condicionesUso,
  onCondicionesUso,
  privacidad,
  onPrivacidad,
  marketingEmail,
  onMarketingEmail,
  errorField = "",
  idPrefix = "reg",
}) {
  return (
    <div className="flex flex-col gap-3">
      <ConsentCheckbox
        id={`${idPrefix}-condiciones-uso`}
        checked={condicionesUso}
        onChange={onCondicionesUso}
        required
        errorField={errorField}
      >
        {t.consentCondicionesUsoA}
        <Link
          href={LEGAL_DOC_PATHS.terminos}
          target="_blank"
          style={{ color: PRIMARY, textDecoration: "underline" }}
        >
          {t.consentCondicionesUsoLinkTerminos}
        </Link>
        {t.consentCondicionesUsoB}
        <Link
          href={LEGAL_DOC_PATHS.cancelaciones}
          target="_blank"
          style={{ color: PRIMARY, textDecoration: "underline" }}
        >
          {t.consentCondicionesUsoLinkCancelaciones}
        </Link>
        {t.consentCondicionesUsoC}
      </ConsentCheckbox>

      <ConsentCheckbox
        id={`${idPrefix}-privacidad`}
        checked={privacidad}
        onChange={onPrivacidad}
        required
        errorField={errorField}
      >
        {t.consentPrivacidadA}
        <Link
          href={LEGAL_DOC_PATHS.privacidad}
          target="_blank"
          style={{ color: PRIMARY, textDecoration: "underline" }}
        >
          {t.consentPrivacidadLink}
        </Link>
        {t.consentPrivacidadB}
      </ConsentCheckbox>

      <ConsentCheckbox
        id={`${idPrefix}-marketing-email`}
        checked={marketingEmail}
        onChange={onMarketingEmail}
      >
        {t.consentMarketingEmail}
      </ConsentCheckbox>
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
}) {
  return (
    <label
      htmlFor={id}
      className="flex min-h-[44px] cursor-pointer items-start gap-3"
    >
      <input
        type="checkbox"
        id={id}
        aria-required={required ? "true" : undefined}
        aria-describedby={
          required && errorField === "terminos" ? "registro-error" : undefined
        }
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
