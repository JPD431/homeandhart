"use client";

import { useEffect, useState } from "react";
import { useCleanPathname } from "@/app/lib/use-clean-pathname";
import { supabase } from "@/app/lib/supabase";
import { PRIVACY_VERSION, TERMS_VERSION } from "@/app/lib/legal-versions";
import { BRAND } from "@/app/components/brand";
import { useLang } from "@/app/lib/LangContext";
import { useTranslation } from "@/app/lib/i18n";
import {
  buildConsentsFromUiCheckboxes,
  validateRequiredRegistrationConsents,
} from "@/app/lib/registration-consents";
import RegistrationConsentsFields from "@/app/components/RegistrationConsentsFields";

const PRIMARY = BRAND.primary;

const SKIP_PREFIXES = [
  "/login",
  "/registro",
  "/recuperar-contrasena",
  "/nueva-contrasena",
  "/legal",
  "/api",
  "/auth",
  "/referencias/",
];

function shouldSkipPath(pathname) {
  if (!pathname) return true;
  return SKIP_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`) || pathname.startsWith(p),
  );
}

/**
 * Modal bloqueante para usuarios logueados sin consentimiento vigente
 * (cuentas antiguas o tras cambio de versión de documentos).
 * Mismas 4 casillas obligatorias separadas que el registro (+ marketing opcional).
 */
export default function LegalConsentGate() {
  const pathname = useCleanPathname();
  const { lang } = useLang();
  const t = useTranslation(lang).registro;
  const [open, setOpen] = useState(false);
  const [mayorEdad, setMayorEdad] = useState(false);
  const [condiciones, setCondiciones] = useState(false);
  const [privacidad, setPrivacidad] = useState(false);
  const [intermediacion, setIntermediacion] = useState(false);
  const [marketingEmail, setMarketingEmail] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [errorField, setErrorField] = useState("");
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    if (shouldSkipPath(pathname)) {
      setOpen(false);
      setChecking(false);
      return;
    }

    let cancelled = false;

    async function check() {
      setChecking(true);
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user || cancelled) {
          if (!cancelled) setOpen(false);
          return;
        }

        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select(
            "acepto_terminos_at, terminos_version, acepto_privacidad_at, privacidad_version",
          )
          .eq("id", user.id)
          .maybeSingle();

        if (cancelled) return;

        // Si columnas aún no existen en BD, no bloquear la app
        if (profileError) {
          setOpen(false);
          return;
        }

        const ok =
          profile?.acepto_terminos_at &&
          profile?.terminos_version === TERMS_VERSION &&
          profile?.acepto_privacidad_at &&
          profile?.privacidad_version === PRIVACY_VERSION;

        setOpen(!ok);
      } catch {
        if (!cancelled) setOpen(false);
      } finally {
        if (!cancelled) setChecking(false);
      }
    }

    check();
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  async function handleAccept() {
    setError("");
    setErrorField("");
    const consents = buildConsentsFromUiCheckboxes({
      mayorEdad,
      condiciones,
      privacidad,
      intermediacion,
      marketingEmail,
      autorizacionPublicidad: false,
    });
    const validation = validateRequiredRegistrationConsents(consents, {
      lang,
    });
    if (!validation.ok) {
      setError(validation.error || t.errorTerminos);
      setErrorField(validation.missing?.[0] || "terminos_cancelaciones");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/accept-legal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          acepto_terminos: true,
          acepto_privacidad: true,
          mayor_edad: consents.mayor_edad,
          terminos_cancelaciones: consents.terminos_cancelaciones,
          intermediacion: consents.intermediacion,
          privacidad: consents.privacidad,
          marketing_email: consents.marketing_email,
          source: "reaceptacion",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "No se pudo guardar");
      }
      setOpen(false);
      setMayorEdad(false);
      setCondiciones(false);
      setPrivacidad(false);
      setIntermediacion(false);
      setMarketingEmail(false);
    } catch (err) {
      setError(err?.message || "Error al guardar el consentimiento");
    } finally {
      setLoading(false);
    }
  }

  if (checking || !open) return null;

  const canContinue =
    !loading && mayorEdad && condiciones && privacidad && intermediacion;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-consent-title"
    >
      <div
        className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
        style={{ border: `1px solid ${BRAND.border}` }}
      >
        <h2
          id="legal-consent-title"
          className="text-lg font-semibold text-[#1a1a1a]"
        >
          Actualiza tu aceptación legal
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[#555]">
          Para seguir usando Home&amp;Heart necesitamos tu aceptación de los
          términos y la política de privacidad vigentes (versiones{" "}
          {TERMS_VERSION} / {PRIVACY_VERSION}).
        </p>

        <div className="mt-5">
          <RegistrationConsentsFields
            t={t}
            mayorEdad={mayorEdad}
            onMayorEdad={setMayorEdad}
            condiciones={condiciones}
            onCondiciones={setCondiciones}
            privacidad={privacidad}
            onPrivacidad={setPrivacidad}
            intermediacion={intermediacion}
            onIntermediacion={setIntermediacion}
            marketingEmail={marketingEmail}
            onMarketingEmail={setMarketingEmail}
            errorField={errorField}
            idPrefix="reaceptacion"
          />
        </div>

        {error && (
          <p
            id="registro-error"
            className="mt-3 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={handleAccept}
          disabled={!canContinue}
          className="mt-5 min-h-[44px] w-full rounded-lg text-sm font-semibold text-white disabled:opacity-50"
          style={{ backgroundColor: PRIMARY }}
        >
          {loading ? "Guardando…" : "Continuar"}
        </button>
      </div>
    </div>
  );
}
