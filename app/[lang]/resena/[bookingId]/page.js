"use client";

import Link from "@/app/components/LocaleLink";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BRAND, SERIF } from "@/app/components/brand";
import {
  canLeaveReview,
  isValidBookingUuid,
  reviewEligibilityMessage,
} from "@/app/lib/reviews";
import { buildLoginUrl } from "@/app/lib/auth-redirect";
import { supabase } from "@/app/lib/supabase";
import { useLang } from "@/app/lib/LangContext";
import { useTranslation } from "@/app/lib/i18n";

const INACTIVE = "#e0e0e0";
const ICON_SIZE = 36;

const VERTICAL_CONFIG = {
  alojamiento: { color: "#1d4f91" },
  mascotas: { color: "#c47d1a" },
  ninos: { color: "#0e7a5c" },
};

function getVerticalConfig(vertical) {
  return VERTICAL_CONFIG[vertical] ?? VERTICAL_CONFIG.alojamiento;
}

function Logo() {
  return (
    <p className="text-center text-2xl font-semibold tracking-tight">
      <span style={{ color: "#111111" }}>Home</span>
      <span style={{ color: BRAND.primary, fontStyle: "italic" }}>&</span>
      <span style={{ color: "#111111" }}>Heart</span>
    </p>
  );
}

function VerticalRatingIcon({ vertical, filled, size = ICON_SIZE }) {
  const { color } = getVerticalConfig(vertical);
  const activeColor = filled ? color : INACTIVE;

  if (vertical === "mascotas") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill={activeColor}
        aria-hidden
      >
        <circle cx="7" cy="4" r="1.5" />
        <circle cx="12" cy="3" r="1.5" />
        <circle cx="17" cy="4" r="1.5" />
        <circle cx="4.5" cy="8.5" r="1.5" />
        <path d="M12 22c-3.5 0-7-2-7-6 0-2 1.5-3.5 3-4.5 1-.7 2.5-1 4-1s3 .3 4 1c1.5 1 3 2.5 3 4.5 0 4-3.5 6-7 6z" />
      </svg>
    );
  }

  if (vertical === "ninos") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill={activeColor}
        aria-hidden
      >
        <path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z" />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? activeColor : "none"}
      stroke={activeColor}
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
      <polyline points="9 22 9 12 15 12 15 22" />
    </svg>
  );
}

function VerticalRatingDisplay({ vertical, value }) {
  return (
    <div className="flex gap-1.5">
      {[1, 2, 3, 4, 5].map((level) => (
        <VerticalRatingIcon
          key={level}
          vertical={vertical}
          filled={level <= value}
        />
      ))}
    </div>
  );
}

function VerticalRatingSelector({
  vertical,
  value,
  hover,
  onSelect,
  onHover,
  onLeave,
  unit,
}) {
  return (
    <div className="flex justify-center gap-2" onMouseLeave={onLeave}>
      {[1, 2, 3, 4, 5].map((level) => {
        const active = (hover || value) >= level;
        return (
          <button
            key={level}
            type="button"
            onMouseEnter={() => onHover(level)}
            onClick={() => onSelect(level)}
            className="transition-transform duration-200 ease-out hover:scale-110"
            aria-label={`${level} ${unit}${level > 1 ? "s" : ""}`}
          >
            <VerticalRatingIcon vertical={vertical} filled={active} />
          </button>
        );
      })}
    </div>
  );
}

function formatShortName(nombre, apellido) {
  const first = nombre?.trim() || "";
  const lastInitial = apellido?.trim()?.[0] ? `${apellido.trim()[0]}.` : "";
  return [first, lastInitial].filter(Boolean).join(" ");
}

export default function ResenaPage() {
  const router = useRouter();
  const params = useParams();
  const bookingId = params.bookingId;
  const { lang } = useLang();
  const t = useTranslation(lang);

  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [wrongAccount, setWrongAccount] = useState(false);
  const [sessionEmail, setSessionEmail] = useState("");
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [proveedorNombre, setProveedorNombre] = useState("");
  const [servicioTitulo, setServicioTitulo] = useState("");
  const [vertical, setVertical] = useState("alojamiento");
  const [bookingMeta, setBookingMeta] = useState(null);
  const [existingReview, setExistingReview] = useState(null);
  const [valoracion, setValoracion] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [comentario, setComentario] = useState("");
  const [declaracion, setDeclaracion] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");

  const submitLabels = {
    alojamiento: t.resena.submitAlojamiento,
    mascotas: t.resena.submitMascotas,
    ninos: t.resena.submitNinos,
  };
  const units = {
    alojamiento: t.resena.unitAlojamiento,
    mascotas: t.resena.unitMascotas,
    ninos: t.resena.unitNinos,
  };
  const submitLabel = submitLabels[vertical] ?? submitLabels.alojamiento;
  const unit = units[vertical] ?? units.alojamiento;

  useEffect(() => {
    async function load() {
      setWrongAccount(false);
      setSessionEmail("");

      if (!isValidBookingUuid(bookingId)) {
        setErrorMessage(t.resena.noEncontrada);
        setLoading(false);
        return;
      }

      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        router.replace(buildLoginUrl(`/resena/${bookingId}`));
        return;
      }

      const { data: booking, error: bookingError } = await supabase
        .from("bookings")
        .select("*")
        .eq("id", bookingId)
        .single();

      // Con sesión, si RLS no devuelve la fila suele ser otra cuenta (no “no existe”).
      if (bookingError || !booking) {
        setWrongAccount(true);
        setSessionEmail(user.email || "");
        setErrorMessage(t.resena.otraCuenta);
        setLoading(false);
        return;
      }

      const { data: review } = await supabase
        .from("reviews")
        .select("*")
        .eq("booking_id", bookingId)
        .maybeSingle();

      const eligibility = canLeaveReview(booking, {
        hasReview: Boolean(review),
        userId: user.id,
      });

      // Sin permiso / no completada / fuera de plazo: mensaje y salir (salvo ya reseñada).
      if (!eligibility.ok && eligibility.reason !== "already_reviewed") {
        setErrorMessage(reviewEligibilityMessage(eligibility.reason));
        setLoading(false);
        return;
      }

      const { data: service } = await supabase
        .from("services")
        .select("id, titulo, proveedor_id, vertical")
        .eq("id", booking.service_id)
        .single();

      if (service?.proveedor_id && service.proveedor_id === user.id) {
        setErrorMessage(t.resena.errorPropio);
        setLoading(false);
        return;
      }

      const { data: proveedor } = await supabase
        .from("profiles_public")
        .select("nombre, apellido")
        .eq("id", service?.proveedor_id)
        .single();

      setBookingMeta({
        clienteId: user.id,
        proveedorId: service?.proveedor_id,
        serviceId: service?.id,
        canSubmit: eligibility.ok,
      });
      setProveedorNombre(
        formatShortName(proveedor?.nombre, proveedor?.apellido) || "Proveedor",
      );
      setServicioTitulo(service?.titulo || "Servicio");
      setVertical(service?.vertical || "alojamiento");
      setExistingReview(review);
      if (review) {
        setValoracion(review.valoracion);
        setComentario(review.comentario || "");
      }
      setLoading(false);
    }

    load();
  }, [router, bookingId, t]);

  async function handleSwitchAccount() {
    setSwitchingAccount(true);
    try {
      await supabase.auth.signOut();
      router.replace(buildLoginUrl(`/resena/${bookingId}`));
    } catch {
      setSwitchingAccount(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setErrorMessage("");

    if (!bookingMeta?.canSubmit) {
      setErrorMessage(t.resena.errorNoAhora);
      return;
    }

    if (valoracion < 1) {
      setErrorMessage(t.resena.errorValoracion);
      return;
    }

    if (!declaracion) {
      setErrorMessage(
        t.declaraciones?.requerida ||
          "Debes marcar la declaración obligatoria antes de enviar.",
      );
      return;
    }

    setSubmitting(true);

    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          booking_id: bookingId,
          valoracion,
          comentario: comentario.trim() || undefined,
          declaracion_resena: true,
        }),
      });
      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 409 || payload.code === "already_reviewed") {
          setErrorMessage(
            payload.error || t.resena.errorYaValorado,
          );
          setExistingReview({
            valoracion,
            comentario: comentario.trim() || null,
          });
          return;
        }
        setErrorMessage(payload.error || t.resena.errorGuardar);
        return;
      }

      setSuccessMessage(t.resena.gracias);
      setTimeout(() => {
        router.push("/historial");
      }, 2000);
    } catch (err) {
      setErrorMessage(err.message || t.resena.errorGuardar);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div
        className="flex min-h-screen items-center justify-center font-sans"
        style={{ backgroundColor: BRAND.warm }}
      >
        <p className="text-sm text-[#666]">{t.resena.cargando}</p>
      </div>
    );
  }

  return (
    <div
      className="flex min-h-screen items-center justify-center px-4 py-12 font-sans"
      style={{ backgroundColor: BRAND.warm }}
    >
      <div
        className="w-full max-w-lg rounded-2xl border bg-white p-8 shadow-sm sm:p-10"
        style={{ borderColor: BRAND.border }}
      >
        <Logo />

        {errorMessage && !existingReview && !successMessage ? (
          <div className="mt-8 text-center">
            <p className="text-sm leading-relaxed text-[#666]">{errorMessage}</p>
            {wrongAccount && sessionEmail ? (
              <p className="mt-3 text-sm font-medium text-[#444]">
                {t.resena.sesionActual(sessionEmail)}
              </p>
            ) : null}
            <div className="mt-6 flex flex-col items-center gap-3">
              {wrongAccount ? (
                <button
                  type="button"
                  onClick={handleSwitchAccount}
                  disabled={switchingAccount}
                  className="min-h-[44px] w-full max-w-sm rounded-xl px-4 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                  style={{ backgroundColor: BRAND.primary }}
                >
                  {t.resena.cerrarSesionOtraCuenta}
                </button>
              ) : null}
              <Link
                href="/historial"
                className="inline-block text-sm font-semibold no-underline"
                style={{ color: BRAND.primary }}
              >
                {t.resena.volverHistorial}
              </Link>
            </div>
          </div>
        ) : existingReview ? (
          <div className="mt-8 text-center">
            <h1
              className="text-2xl font-bold text-[#1a1a1a]"
              style={{ fontFamily: SERIF }}
            >
              {t.resena.yaValorado}
            </h1>
            <p className="mt-2 text-sm text-[#666]">
              {proveedorNombre} · {servicioTitulo}
            </p>
            <div className="mt-6 flex justify-center">
              <VerticalRatingDisplay
                vertical={vertical}
                value={existingReview.valoracion}
              />
            </div>
            {existingReview.comentario && (
              <p className="mt-4 rounded-xl bg-[#f7f5f2] px-4 py-3 text-sm leading-relaxed text-[#444]">
                {existingReview.comentario}
              </p>
            )}
          </div>
        ) : (
          <>
            <h1
              className="mt-8 text-center text-2xl font-bold text-[#1a1a1a]"
              style={{ fontFamily: SERIF }}
            >
              {t.resena.tituloPregunta}
            </h1>
            <p className="mt-2 text-center text-sm text-[#666]">
              {proveedorNombre} · {servicioTitulo}
            </p>

            <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-6">
              <VerticalRatingSelector
                vertical={vertical}
                value={valoracion}
                hover={hoverRating}
                onSelect={setValoracion}
                onHover={setHoverRating}
                onLeave={() => setHoverRating(0)}
                unit={unit}
              />

              <div>
                <label
                  htmlFor="comentario"
                  className="mb-1.5 block text-xs font-medium text-[#444]"
                >
                  {t.resena.labelComentario}
                </label>
                <textarea
                  id="comentario"
                  rows={4}
                  value={comentario}
                  onChange={(e) => setComentario(e.target.value)}
                  placeholder={t.resena.placeholderComentario}
                  className="w-full resize-y rounded-xl border px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#1d4f91]/30"
                  style={{ borderColor: BRAND.border }}
                />
                <p className="mt-1.5 text-[13px] font-normal not-italic leading-snug text-[#4a4a4a]">
                  {t.declaraciones?.avisoMensajeLibre ||
                    "No incluyas datos de salud ni de otras personas salvo que sean imprescindibles para el servicio."}
                </p>
              </div>

              <label
                htmlFor="declaracion-resena"
                className="flex cursor-pointer items-start gap-2 text-xs leading-relaxed text-[#444]"
              >
                <input
                  id="declaracion-resena"
                  type="checkbox"
                  checked={declaracion}
                  onChange={(e) => setDeclaracion(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0"
                />
                <span>
                  {t.declaraciones?.resena ||
                    "Declaro que esta reseña se basa en mi experiencia real con este servicio."}
                </span>
              </label>

              {successMessage && (
                <p className="rounded-lg bg-green-50 px-4 py-3 text-sm text-green-700">
                  {successMessage}
                </p>
              )}

              {errorMessage && (
                <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
                  {errorMessage}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting || !!successMessage || !declaracion}
                className="w-full rounded-xl py-3.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                style={{ backgroundColor: BRAND.primary }}
              >
                {submitting ? t.resena.enviando : submitLabel}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
