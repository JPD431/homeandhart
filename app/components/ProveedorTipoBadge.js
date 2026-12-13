"use client";

import { providerTipoLabel } from "@/app/lib/provider-display";
import { useLang } from "@/app/lib/LangContext";
import { useTranslation } from "@/app/lib/i18n";

/**
 * Etiqueta discreta Particular / Profesional. Sin tipo → no renderiza.
 * @param {{ tipo?: string | null, className?: string }} props
 */
export default function ProveedorTipoBadge({ tipo = null, className = "" }) {
  const { lang } = useLang();
  const t = useTranslation(lang);
  const label = providerTipoLabel(tipo, {
    particular:
      t?.providerDeclarations?.tipoParticularCorto ||
      t?.providerDeclarations?.tipoParticular ||
      "Particular",
    profesional:
      t?.providerDeclarations?.tipoProfesionalCorto ||
      "Profesional",
  });

  if (!label) return null;

  return (
    <span
      className={`inline-block text-[13px] font-normal not-italic text-[#4a4a4a] ${className}`}
    >
      {label}
    </span>
  );
}
