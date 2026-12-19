"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import {
  COOKIE_CONSENT_CHANGED_EVENT,
  hasValidConsentDecision,
  readCookieConsent,
} from "@/app/lib/cookie-notice";
import {
  applyConsentChange,
  ensureGtagStub,
  getAnalyticsEnvIds,
  isAnalyticsPathExcluded,
  trackPageView,
} from "@/app/lib/analytics";
import { useCleanPathname } from "@/app/lib/use-clean-pathname";

/** @param {unknown} id */
export function isNumericMetaPixelId(id) {
  return typeof id === "string" && /^\d+$/.test(id);
}

/** @param {{ advertising?: boolean, metaPixelId?: unknown }} opts */
export function shouldLoadMetaPixel({ advertising, metaPixelId } = {}) {
  return advertising === true && isNumericMetaPixelId(metaPixelId);
}

/**
 * Snippet base de Meta + init (+ PageView opcional) dentro del mismo inline script.
 * @param {string} metaPixelId
 * @param {{ sendPageView?: boolean }} [opts]
 */
export function buildMetaPixelBootstrapHtml(metaPixelId, opts = {}) {
  const idJson = JSON.stringify(metaPixelId);
  const sendPageView = opts.sendPageView === true;
  return `
                !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
                n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
                n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
                t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script',
                'https://connect.facebook.net/en_US/fbevents.js');
                fbq('init', ${idJson});
                ${sendPageView ? "fbq('track','PageView');" : ""}
              `;
}

/**
 * Carga GA4 / Google Ads / Meta Pixel solo con consentimiento.
 * El default denied de Consent Mode v2 va en el layout (beforeInteractive).
 */
export default function ConsentScripts() {
  const pathname = useCleanPathname();
  const [{ analytics, advertising }, setConsentFlags] = useState({
    analytics: false,
    advertising: false,
  });
  const { gaId, gadsId, metaPixelId } = getAnalyticsEnvIds();
  const needsGoogle = Boolean(
    (analytics && gaId) || (advertising && (gaId || gadsId)),
  );
  const googleIdForSrc = gaId || gadsId;
  const loadMetaPixel = shouldLoadMetaPixel({ advertising, metaPixelId });
  const skipInitialMetaPageViewRef = useRef(true);

  useEffect(() => {
    function syncFromStorage() {
      const consent = readCookieConsent();
      if (!hasValidConsentDecision(consent)) {
        setConsentFlags({ analytics: false, advertising: false });
        return;
      }
      setConsentFlags({
        analytics: consent.analytics,
        advertising: consent.advertising,
      });
      applyConsentChange(consent);
    }

    syncFromStorage();
    window.addEventListener(COOKIE_CONSENT_CHANGED_EVENT, syncFromStorage);
    window.addEventListener("storage", syncFromStorage);
    return () => {
      window.removeEventListener(COOKIE_CONSENT_CHANGED_EVENT, syncFromStorage);
      window.removeEventListener("storage", syncFromStorage);
    };
  }, []);

  useEffect(() => {
    if (!analytics) return;
    trackPageView(pathname || "/");
  }, [pathname, analytics]);

  useEffect(() => {
    if (!loadMetaPixel) return;
    if (skipInitialMetaPageViewRef.current) {
      skipInitialMetaPageViewRef.current = false;
      return;
    }
    if (typeof window.fbq !== "function") return;
    if (isAnalyticsPathExcluded(pathname || "/")) return;
    window.fbq("track", "PageView");
  }, [pathname, loadMetaPixel]);

  function initGoogleTags() {
    ensureGtagStub();
    const consent = readCookieConsent();
    applyConsentChange(consent);
    window.gtag("js", new Date());
    if (analytics && gaId) {
      window.gtag("config", gaId, {
        send_page_view: false,
        anonymize_ip: true,
      });
    }
    if (advertising && gadsId) {
      window.gtag("config", gadsId);
    }
  }

  const sendInitialMetaPageView = !isAnalyticsPathExcluded(pathname || "/");

  return (
    <>
      {needsGoogle && googleIdForSrc ? (
        <Script
          id="gtag-src"
          src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(googleIdForSrc)}`}
          strategy="afterInteractive"
          onLoad={initGoogleTags}
        />
      ) : null}

      {loadMetaPixel ? (
        <Script
          id="meta-pixel"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: buildMetaPixelBootstrapHtml(metaPixelId, {
              sendPageView: sendInitialMetaPageView,
            }),
          }}
        />
      ) : null}
    </>
  );
}
