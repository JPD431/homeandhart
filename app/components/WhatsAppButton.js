"use client";

import { useEffect, useState } from "react";
import {
  COOKIE_CONSENT_CHANGED_EVENT,
  hasValidConsentDecision,
  readCookieConsent,
} from "@/app/lib/cookie-notice";
import { WHATSAPP_ATENCION_DIGITS } from "@/app/lib/contacto";
import { useLang } from "@/app/lib/LangContext";
import { useTranslation } from "@/app/lib/i18n";
import { useCleanPathname } from "@/app/lib/use-clean-pathname";

/** Por debajo del CookieBanner (z-50) y de InstallPWA (9999) / modales. */
const Z_INDEX = 40;

/**
 * @param {string} phoneDigits
 * @param {string} message
 */
export function buildWhatsAppHref(phoneDigits, message) {
  const digits = String(phoneDigits || "").replace(/\D/g, "");
  if (!digits) return "";
  return `https://wa.me/${digits}?text=${encodeURIComponent(message || "")}`;
}

function isAdminPath(pathname) {
  const path = pathname || "/";
  return path === "/admin" || path.startsWith("/admin/");
}

/** ¿Hay banner de cookies (sin decisión válida)? */
export function isCookieBannerLikelyVisible() {
  if (typeof window === "undefined") return false;
  try {
    return !hasValidConsentDecision(readCookieConsent());
  } catch {
    return true;
  }
}

/**
 * Enlace flotante wa.me (sin gate de cookies). Exportado para tests.
 * @param {{
 *   phoneDigits: string,
 *   message: string,
 *   ariaLabel: string,
 * }} props
 */
export function WhatsAppFabLink({ phoneDigits, message, ariaLabel }) {
  const digits = String(phoneDigits || "").replace(/\D/g, "");
  if (!digits) return null;
  const href = buildWhatsAppHref(digits, message);

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={ariaLabel}
      className="fixed flex h-14 w-14 items-center justify-center rounded-full shadow-md transition-opacity hover:opacity-90"
      style={{
        right: "max(1rem, env(safe-area-inset-right, 0px))",
        bottom:
          "max(1.25rem, calc(1.25rem + env(safe-area-inset-bottom, 0px)))",
        backgroundColor: "#25D366",
        zIndex: Z_INDEX,
      }}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        width="28"
        height="28"
        aria-hidden="true"
        focusable="false"
      >
        <path
          fill="#ffffff"
          d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.435 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"
        />
      </svg>
    </a>
  );
}

/**
 * Botón flotante de WhatsApp (solo enlace; sin scripts de terceros).
 * @param {{ phoneDigits?: string }} [props]
 */
export default function WhatsAppButton({
  phoneDigits = WHATSAPP_ATENCION_DIGITS,
} = {}) {
  const { lang } = useLang();
  const t = useTranslation(lang);
  const pathname = useCleanPathname();
  // Oculto por defecto en SSR y 1.er paint del cliente → sin mismatch de hidratación.
  // El useEffect sincroniza tras montar según el consentimiento real.
  const [cookieBannerUp, setCookieBannerUp] = useState(true);

  useEffect(() => {
    function sync() {
      setCookieBannerUp(isCookieBannerLikelyVisible());
    }
    sync();
    window.addEventListener(COOKIE_CONSENT_CHANGED_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(COOKIE_CONSENT_CHANGED_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const digits = String(phoneDigits || "").replace(/\D/g, "");
  if (!digits) return null;
  if (isAdminPath(pathname)) return null;
  // Mientras el banner de cookies esté visible (o aún no hemos sincronizado), no mostrar.
  if (cookieBannerUp) return null;

  const message =
    t?.whatsappFab?.mensaje ||
    (lang === "en"
      ? "Hi, I have a question about Home&Heart."
      : "Hola, tengo una duda sobre Home&Heart.");
  const ariaLabel =
    t?.whatsappFab?.ariaLabel ||
    (lang === "en"
      ? "Chat with us on WhatsApp"
      : "Escríbenos por WhatsApp");

  return (
    <WhatsAppFabLink
      phoneDigits={digits}
      message={message}
      ariaLabel={ariaLabel}
    />
  );
}
