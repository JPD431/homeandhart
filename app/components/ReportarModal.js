"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { BRAND } from "@/app/components/brand";
import { MOTIVOS_REPORTE_PERFIL } from "@/app/lib/report-severity";
import { UBICACION_MAX_LEN } from "@/app/lib/report-notificacion";
import { supabase } from "@/app/lib/supabase";
import { useLang } from "@/app/lib/LangContext";
import { useTranslation } from "@/app/lib/i18n";

const MOTIVOS = MOTIVOS_REPORTE_PERFIL;

const inputClass =
  "w-full rounded-xl border px-4 py-3 text-sm text-[#1a1a1a] outline-none focus:ring-2 focus:ring-[#1d4f91]/30";

export default function ReportarModal({
  open,
  onClose,
  reportedName,
  reportedId,
  bookingId = null,
  tipo,
  fechaInicio = null,
  fechaFin = null,
}) {
  const { lang } = useLang();
  const t = useTranslation(lang);
  const d = t?.declaraciones;
  const [motivo, setMotivo] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [ubicacion, setUbicacion] = useState("");
  const [notificanteNombre, setNotificanteNombre] = useState("");
  const [notificanteCorreo, setNotificanteCorreo] = useState("");
  const [declaracion, setDeclaracion] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    setMotivo("");
    setDescripcion("");
    setUbicacion(
      typeof window !== "undefined" ? window.location.href.slice(0, UBICACION_MAX_LEN) : "",
    );
    setDeclaracion(false);
    setSubmitting(false);
    setError("");
    setSuccess(false);
    setNotificanteNombre("");
    setNotificanteCorreo("");

    let cancelled = false;
    async function loadNotificante() {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user || cancelled) return;

        const { data: profile } = await supabase
          .from("profiles")
          .select("nombre, apellido")
          .eq("id", user.id)
          .maybeSingle();

        if (cancelled) return;

        const nombre =
          [profile?.nombre, profile?.apellido].filter(Boolean).join(" ") ||
          "Usuario";
        setNotificanteNombre(nombre);
        setNotificanteCorreo(user.email || "");
      } catch {
        if (!cancelled) {
          setNotificanteNombre("");
          setNotificanteCorreo("");
        }
      }
    }
    void loadNotificante();
    return () => {
      cancelled = true;
    };
  }, [open]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!motivo) {
      setError(d?.eligeMotivo || "Elige un motivo…");
      return;
    }
    if (!descripcion.trim()) {
      setError(
        d?.describeProblemaAntes || "Describe el problema antes de enviar.",
      );
      return;
    }
    const ubicacionTrim = ubicacion.trim();
    if (!ubicacionTrim) {
      setError(
        d?.ubicacionRequerida ||
          "Indica dónde está el contenido (enlace o descripción).",
      );
      return;
    }
    if (ubicacionTrim.length > UBICACION_MAX_LEN) {
      setError(
        d?.ubicacionDemasiadoLarga ||
          `La ubicación no puede superar ${UBICACION_MAX_LEN} caracteres.`,
      );
      return;
    }
    if (!declaracion) {
      setError(
        d?.requerida ||
          "Debes marcar la declaración obligatoria antes de enviar.",
      );
      return;
    }

    setSubmitting(true);
    setError("");

    try {
      const res = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reported_id: reportedId,
          reported_name: reportedName,
          booking_id: bookingId || null,
          tipo,
          motivo,
          descripcion: descripcion.trim(),
          ubicacion: ubicacionTrim,
          fecha_inicio: fechaInicio || null,
          fecha_fin: fechaFin || null,
          declaracion_reporte: true,
        }),
      });
      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(payload.error || "No se pudo enviar el reporte");
      }

      setSuccess(true);
    } catch (err) {
      setError(err.message || "No se pudo enviar el reporte.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleClose() {
    onClose();
  }

  const canSubmit =
    Boolean(motivo) &&
    Boolean(descripcion.trim()) &&
    Boolean(ubicacion.trim()) &&
    declaracion &&
    !submitting;

  if (!open || !mounted) return null;

  const notificanteLine =
    notificanteNombre || notificanteCorreo
      ? `${notificanteNombre || "Usuario"}${
          notificanteCorreo ? ` · ${notificanteCorreo}` : ""
        }`
      : null;

  const modal = (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div
        className="w-full max-w-md rounded-2xl border bg-white p-6 shadow-lg"
        style={{ borderColor: BRAND.border }}
        role="dialog"
        aria-labelledby="reportar-title"
      >
        {success ? (
          <div className="text-center">
            <p className="text-lg font-semibold text-green-700">
              Reporte enviado. Nuestro equipo lo revisará en 24h.
            </p>
            <button
              type="button"
              onClick={handleClose}
              className="mt-6 rounded-xl px-5 py-2.5 text-sm font-semibold text-white no-underline transition-opacity hover:opacity-90"
              style={{
                backgroundColor: BRAND.primary,
                color: "#fff",
                textDecoration: "none",
              }}
            >
              Cerrar
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <h2
              id="reportar-title"
              className="text-lg font-semibold text-[#1a1a1a]"
            >
              {d?.denunciarModalTitulo || "Denunciar"} {reportedName}
            </h2>

            <div className="mt-4">
              <label
                htmlFor="report-motivo"
                className="mb-1.5 block text-xs font-medium text-[#444]"
              >
                Motivo
              </label>
              <select
                id="report-motivo"
                value={motivo}
                required
                onChange={(e) => setMotivo(e.target.value)}
                className={inputClass}
                style={{ borderColor: BRAND.border }}
              >
                <option value="">
                  {d?.eligeMotivo || "Elige un motivo…"}
                </option>
                {MOTIVOS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>

            <div className="mt-4">
              <label
                htmlFor="report-descripcion"
                className="mb-1.5 block text-xs font-medium text-[#444]"
              >
                {d?.describeProblema || "Describe el problema"}
              </label>
              <textarea
                id="report-descripcion"
                rows={4}
                required
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                placeholder="Cuéntanos qué ha ocurrido..."
                className={`${inputClass} resize-y`}
                style={{ borderColor: BRAND.border }}
              />
              <p className="mt-1.5 text-[13px] font-normal not-italic leading-snug text-[#4a4a4a]">
                {d?.avisoMensajeLibre ||
                  "No incluyas datos de salud ni de otras personas salvo que sean imprescindibles para el servicio."}
              </p>
            </div>

            <div className="mt-4">
              <label
                htmlFor="report-ubicacion"
                className="mb-1.5 block text-xs font-medium text-[#444]"
              >
                {d?.ubicacionLabel ||
                  "¿Dónde está el contenido? (enlace o descripción)"}
              </label>
              <input
                id="report-ubicacion"
                type="text"
                required
                maxLength={UBICACION_MAX_LEN}
                value={ubicacion}
                onChange={(e) => setUbicacion(e.target.value)}
                className={inputClass}
                style={{ borderColor: BRAND.border }}
              />
            </div>

            {notificanteLine ? (
              <div className="mt-4 rounded-xl bg-[#f7f5f2] px-3 py-2.5">
                <p className="m-0 text-xs leading-relaxed text-[#444]">
                  <span className="font-semibold text-[#1a1a1a]">
                    {d?.notificasComo || "Notificas como"}:
                  </span>{" "}
                  {notificanteLine}
                </p>
                <p className="m-0 mt-1 text-[11px] leading-snug text-[#6b6b6b]">
                  {d?.notificasComoNota ||
                    "Estos datos se incluyen en la notificación."}
                </p>
              </div>
            ) : null}

            <label
              htmlFor="report-declaracion"
              className="mt-4 flex cursor-pointer items-start gap-2 text-xs leading-relaxed text-[#444]"
            >
              <input
                id="report-declaracion"
                type="checkbox"
                checked={declaracion}
                onChange={(e) => setDeclaracion(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0"
              />
              <span>
                {d?.reporte ||
                  "Declaro de buena fe que la información de esta notificación es exacta y completa."}
              </span>
            </label>

            {error && (
              <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                {error}
              </p>
            )}

            <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={submitting}
                onClick={handleClose}
                className="rounded-xl border px-4 py-2.5 text-sm font-semibold text-[#666] no-underline transition-colors hover:bg-[#f7f5f2] disabled:opacity-60"
                style={{
                  borderColor: BRAND.border,
                  color: "#666",
                  textDecoration: "none",
                  backgroundColor: "#fff",
                }}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={!canSubmit}
                className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white no-underline transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                style={{
                  color: "#fff",
                  textDecoration: "none",
                  backgroundColor: "#dc2626",
                }}
              >
                {submitting
                  ? d?.enviandoReporte || "Enviando…"
                  : d?.enviarReporte || "Enviar denuncia"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
