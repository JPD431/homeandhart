"use client";

import { useState } from "react";
import ReportarModal from "@/app/components/ReportarModal";
import { useLang } from "@/app/lib/LangContext";
import { useTranslation } from "@/app/lib/i18n";

export default function ReportarPerfilButton({
  proveedorId,
  proveedorNombre,
  label = null,
  className = "",
  variant = "link",
}) {
  const { lang } = useLang();
  const t = useTranslation(lang);
  const [open, setOpen] = useState(false);
  const buttonLabel =
    label || t?.declaraciones?.reportarBtn || "Reportar";

  return (
    <>
      {variant === "plain" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={
            className ||
            "text-[14px] text-[#1d4f91] underline transition-opacity hover:opacity-80"
          }
        >
          {buttonLabel}
        </button>
      ) : (
        <p
          className={`mt-10 text-center text-[14px] text-[#4a4a4a] ${className}`}
        >
          {t?.declaraciones?.reportarPrefijo || "¿Algo va mal?"}{" "}
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="text-[#1d4f91] underline transition-opacity hover:opacity-80"
          >
            {buttonLabel}
          </button>
        </p>
      )}

      <ReportarModal
        open={open}
        onClose={() => setOpen(false)}
        reportedName={proveedorNombre}
        reportedId={proveedorId}
        tipo="proveedor"
      />
    </>
  );
}
