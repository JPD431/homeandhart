"use client";

import Link from "@/app/components/LocaleLink";
import { useEffect, useState } from "react";
import { BRAND } from "@/app/components/brand";
import {
  COOKIE_PREFERENCES_EVENT,
  hasValidConsentDecision,
  readCookieConsent,
  retryPendingCookieConsentSync,
  saveCookieConsent,
  syncCookieConsentToServer,
} from "@/app/lib/cookie-notice";
import { applyConsentChange } from "@/app/lib/analytics";
import { useLang } from "@/app/lib/LangContext";
import { useTranslation } from "@/app/lib/i18n";

const btnBase =
  "min-h-[44px] flex-1 rounded-full px-4 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none sm:min-w-[140px]";

export default function CookieBanner() {
  const { lang } = useLang();
  const c = useTranslation(lang).cookieBanner;
  const [mode, setMode] = useState("hidden"); // hidden | banner | prefs
  const [analytics, setAnalytics] = useState(false);
  const [advertising, setAdvertising] = useState(false);

  useEffect(() => {
    try {
      const existing = readCookieConsent();
      if (hasValidConsentDecision(existing)) {
        setAnalytics(existing.analytics);
        setAdvertising(existing.advertising);
        setMode("hidden");
        void retryPendingCookieConsentSync();
      } else {
        setMode("banner");
      }
    } catch {
      setMode("banner");
    }

    function onOpenPrefs() {
      const existing = readCookieConsent();
      setAnalytics(existing?.analytics === true);
      setAdvertising(existing?.advertising === true);
      setMode("prefs");
    }

    window.addEventListener(COOKIE_PREFERENCES_EVENT, onOpenPrefs);
    return () => window.removeEventListener(COOKIE_PREFERENCES_EVENT, onOpenPrefs);
  }, []);

  function persist(choice) {
    const next = saveCookieConsent(choice);
    applyConsentChange(next);
    setAnalytics(next.analytics);
    setAdvertising(next.advertising);
    setMode("hidden");
    void syncCookieConsentToServer(next);
  }

  if (mode === "hidden") return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cookie-banner-title"
      aria-describedby="cookie-banner-desc"
      className="fixed bottom-0 z-50 border-t bg-white px-4 py-5 shadow-[0_-8px_30px_rgba(0,0,0,0.08)]"
      style={{
        borderColor: BRAND.border,
        left: 0,
        right: 0,
        width: "100%",
        maxWidth: "100vw",
        boxSizing: "border-box",
      }}
    >
      <div className="mx-auto max-w-5xl">
        <p
          id="cookie-banner-title"
          className="text-sm font-semibold text-[#1a1a1a]"
        >
          {c.titulo}
        </p>
        <p
          id="cookie-banner-desc"
          className="mt-1 text-sm leading-relaxed text-[#5c5c5c]"
        >
          {c.texto}
          <Link
            href="/legal/cookies"
            className="font-medium underline underline-offset-2"
            style={{ color: BRAND.primary }}
          >
            {c.politica}
          </Link>
          .
        </p>

        {mode === "prefs" ? (
          <div className="mt-4 space-y-3 rounded-xl border p-4" style={{ borderColor: BRAND.border }}>
            <PreferenceRow
              title={c.catNecesarias}
              description={c.catNecesariasDesc}
              locked
              checked
            />
            <PreferenceRow
              title={c.catAnalitica}
              description={c.catAnaliticaDesc}
              checked={analytics}
              onChange={setAnalytics}
            />
            <PreferenceRow
              title={c.catPublicidad}
              description={c.catPublicidadDesc}
              checked={advertising}
              onChange={setAdvertising}
            />
            <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                className={`${btnBase} border`}
                style={{ borderColor: BRAND.border, color: BRAND.primary, background: "#fff" }}
                onClick={() =>
                  setMode(hasValidConsentDecision() ? "hidden" : "banner")
                }
              >
                {c.cancelar}
              </button>
              <button
                type="button"
                className={btnBase}
                style={{ backgroundColor: BRAND.primary, color: "#fff" }}
                onClick={() => persist({ analytics, advertising })}
              >
                {c.guardar}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <button
              type="button"
              className={`${btnBase} border`}
              style={{
                borderColor: BRAND.border,
                color: BRAND.primary,
                background: "#fff",
              }}
              onClick={() => persist({ analytics: true, advertising: true })}
            >
              {c.aceptarTodo}
            </button>
            <button
              type="button"
              className={`${btnBase} border`}
              style={{
                borderColor: BRAND.border,
                color: BRAND.primary,
                background: "#fff",
              }}
              onClick={() => persist({ analytics: false, advertising: false })}
            >
              {c.rechazarTodo}
            </button>
            <button
              type="button"
              className={`${btnBase} border`}
              style={{
                borderColor: BRAND.border,
                color: BRAND.primary,
                background: "#fff",
              }}
              onClick={() => setMode("prefs")}
            >
              {c.configurar}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function PreferenceRow({ title, description, checked, onChange, locked = false }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-[#1a1a1a]">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-[#6b6b6b]">
          {description}
        </p>
      </div>
      {locked ? (
        <span className="shrink-0 rounded-full bg-[#e6f4f0] px-2.5 py-1 text-[11px] font-semibold text-[#0e7a5c]">
          On
        </span>
      ) : (
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          onClick={() => onChange?.(!checked)}
          className="relative h-7 w-12 shrink-0 rounded-full transition-colors"
          style={{ backgroundColor: checked ? BRAND.primary : "#d1d5db" }}
        >
          <span
            className="absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform"
            style={{ left: checked ? "22px" : "2px" }}
          />
        </button>
      )}
    </div>
  );
}
