"use client";

import Script from "next/script";
import { useEffect, useState } from "react";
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

  function initMetaPixel() {
    if (!metaPixelId || typeof window === "undefined") return;
    // Sin Advanced Matching: no email/teléfono/nombre.
    if (typeof window.fbq !== "function") return;
    window.fbq("init", metaPixelId);
    if (!isAnalyticsPathExcluded(pathname || "/")) {
      window.fbq("track", "PageView");
    }
  }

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

      {advertising && metaPixelId ? (
        <>
          <Script
            id="meta-pixel"
            strategy="afterInteractive"
            dangerouslySetInnerHTML={{
              __html: `
                !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
                n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
                n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
                t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script',
                'https://connect.facebook.net/en_US/fbevents.js');
              `,
            }}
            onReady={initMetaPixel}
          />
        </>
      ) : null}
    </>
  );
}
