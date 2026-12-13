"use client";

import { useState } from "react";
import { BRAND } from "@/app/components/brand";
import { getNifCifInlineError, isValidSpanishNifCif } from "@/app/lib/nif-cif";
import { validateProviderDeclarations } from "@/app/lib/provider-declarations";
import { NOMBRE_COMERCIAL_MAX_LEN } from "@/app/lib/provider-display";
import { useLang } from "@/app/lib/LangContext";
import { useTranslation } from "@/app/lib/i18n";

const PRIMARY = BRAND.primary;
const BORDER = BRAND.border;
const LIGHT = BRAND.light;
const WARM = BRAND.warm;

/**
 * POST /api/auth/provider-declarations (exportado para tests).
 * @param {Record<string, unknown>} payload
 * @param {typeof fetch} [fetchImpl]
 */
export async function postProviderDeclarations(payload, fetchImpl = fetch) {
  const res = await fetchImpl("/api/auth/provider-declarations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || "No se pudieron guardar las declaraciones.");
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

/**
 * Formulario reutilizable: tipo proveedor + NIF + 3 casillas + aviso comisión.
 * Usa <div> (no <form>) para poder montarse dentro de otro formulario
 * (p. ej. editar-perfil) sin anidar forms ni disparar el submit exterior.
 * @param {{
 *   onCompleted: (result: {
 *     tipo_proveedor: string,
 *     nif_cif: string | null,
 *     nombre_comercial: string | null,
 *   }) => void,
 *   submitLabel?: string,
 * }} props
 */
export default function ProviderDeclarationsForm({
  onCompleted,
  submitLabel,
}) {
  const { lang } = useLang();
  const t = useTranslation(lang).providerDeclarations;
  const [tipoProveedor, setTipoProveedor] = useState("");
  const [nifCif, setNifCif] = useState("");
  const [nombreComercial, setNombreComercial] = useState("");
  const [nifCifBlurred, setNifCifBlurred] = useState(false);
  const [veracidadNormativa, setVeracidadNormativa] = useState(false);
  const [stripeConnect, setStripeConnect] = useState(false);
  const [responsabilidadFiscal, setResponsabilidadFiscal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const nifInlineKind =
    tipoProveedor === "profesional"
      ? getNifCifInlineError(nifCif, { blurred: nifCifBlurred })
      : null;
  const nifInlineError =
    nifInlineKind === "empty"
      ? t.errorNifCifVacio
      : nifInlineKind === "invalid"
        ? t.errorNifCifInline
        : "";

  const canSubmit =
    !loading &&
    Boolean(tipoProveedor) &&
    veracidadNormativa &&
    stripeConnect &&
    responsabilidadFiscal &&
    (tipoProveedor !== "profesional" || isValidSpanishNifCif(nifCif));

  async function handleSubmit(e) {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    setError("");

    const payload = {
      tipo_proveedor: tipoProveedor,
      nif_cif: nifCif,
      nombre_comercial: nombreComercial,
      veracidad_normativa: veracidadNormativa,
      stripe_connect: stripeConnect,
      responsabilidad_fiscal: responsabilidadFiscal,
    };
    const local = validateProviderDeclarations(payload);
    if (!local.ok) {
      setError(
        local.missing?.includes("nif_cif") && nifCif.trim()
          ? t.errorNifCif
          : t.errorObligatorias,
      );
      return;
    }

    setLoading(true);
    try {
      const data = await postProviderDeclarations(payload);
      onCompleted?.({
        tipo_proveedor: data.tipo_proveedor,
        nif_cif: data.nif_cif ?? null,
        nombre_comercial: data.nombre_comercial ?? null,
      });
    } catch (err) {
      setError(err?.message || t.errorGuardar);
    } finally {
      setLoading(false);
    }
  }

  /** Evita que Enter envíe el <form> exterior (editar-perfil). */
  function onFieldKeyDown(e) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    if (canSubmit) {
      void handleSubmit(e);
    }
  }

  return (
    <div className="flex flex-col gap-3" data-testid="provider-declarations">
      <p className="text-sm leading-relaxed text-[#555]">{t.intro}</p>

      <p
        className="m-0 text-[11px] font-semibold uppercase tracking-wide text-[#6b6b6b]"
      >
        {t.tipoProveedorTitulo}
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        {[
          { id: "particular", label: t.tipoParticular },
          { id: "profesional", label: t.tipoProfesional },
        ].map((opt) => {
          const selected = tipoProveedor === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setTipoProveedor(opt.id);
                if (opt.id !== "profesional") {
                  setNifCif("");
                  setNifCifBlurred(false);
                  setNombreComercial("");
                }
              }}
              className="min-h-[44px] flex-1 rounded-lg px-3 py-2 text-left text-sm font-medium"
              style={{
                border: `1px solid ${selected ? PRIMARY : BORDER}`,
                background: selected ? LIGHT : "#fff",
                color: selected ? PRIMARY : "#1a1a1a",
              }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {tipoProveedor === "profesional" ? (
        <div>
          <label
            htmlFor="provider-nif-cif"
            className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-[#6b6b6b]"
          >
            {t.labelNifCif}
          </label>
          <input
            id="provider-nif-cif"
            type="text"
            autoComplete="off"
            value={nifCif}
            onChange={(e) => setNifCif(e.target.value)}
            onBlur={() => setNifCifBlurred(true)}
            onKeyDown={onFieldKeyDown}
            placeholder={t.placeholderNifCif}
            aria-invalid={nifInlineError ? "true" : undefined}
            aria-describedby={nifInlineError ? "provider-nif-cif-error" : undefined}
            className="min-h-[44px] w-full rounded-md px-3 text-sm"
            style={{
              background: WARM,
              border: `1px solid ${nifInlineError ? "#f1c0c0" : BORDER}`,
              color: "#1a1a1a",
            }}
          />
          {nifInlineError ? (
            <p
              id="provider-nif-cif-error"
              className="mt-1.5 text-xs leading-relaxed"
              style={{ color: "#b42318" }}
            >
              {nifInlineError}
            </p>
          ) : null}

          <div className="mt-3">
            <label
              htmlFor="provider-nombre-comercial"
              className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-[#6b6b6b]"
            >
              {t.labelNombreComercial}
            </label>
            <input
              id="provider-nombre-comercial"
              type="text"
              autoComplete="organization"
              value={nombreComercial}
              maxLength={NOMBRE_COMERCIAL_MAX_LEN}
              onChange={(e) => setNombreComercial(e.target.value)}
              onKeyDown={onFieldKeyDown}
              placeholder={t.placeholderNombreComercial}
              className="min-h-[44px] w-full rounded-md px-3 text-sm"
              style={{
                background: WARM,
                border: `1px solid ${BORDER}`,
                color: "#1a1a1a",
              }}
            />
            <p className="mt-1.5 text-[13px] font-normal not-italic leading-relaxed text-[#4a4a4a]">
              {t.ayudaNombreComercial}
            </p>
          </div>
        </div>
      ) : null}

      <DeclarationCheckbox
        id="provider-veracidad"
        checked={veracidadNormativa}
        onChange={setVeracidadNormativa}
      >
        {t.consentVeracidadNormativa}
      </DeclarationCheckbox>
      <DeclarationCheckbox
        id="provider-stripe"
        checked={stripeConnect}
        onChange={setStripeConnect}
      >
        {t.consentStripeConnect}
      </DeclarationCheckbox>
      <DeclarationCheckbox
        id="provider-fiscal"
        checked={responsabilidadFiscal}
        onChange={setResponsabilidadFiscal}
      >
        {t.consentResponsabilidadFiscal}
      </DeclarationCheckbox>

      <p className="m-0 text-xs leading-relaxed text-[#5c5c5c]">
        {t.avisoComisionProveedor}
      </p>

      {error ? (
        <p className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      ) : null}

      <button
        type="button"
        disabled={!canSubmit}
        onClick={handleSubmit}
        className="min-h-[44px] rounded-lg text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
        style={{ backgroundColor: PRIMARY }}
      >
        {loading ? t.guardando : submitLabel || t.continuar}
      </button>
    </div>
  );
}

function DeclarationCheckbox({ id, checked, onChange, children }) {
  return (
    <label htmlFor={id} className="flex min-h-[44px] cursor-pointer items-start gap-3">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 h-5 w-5 shrink-0 cursor-pointer"
      />
      <span className="text-xs leading-relaxed text-[#444]">{children}</span>
    </label>
  );
}
