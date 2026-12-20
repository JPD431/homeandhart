"use client";

import { useEffect, useState } from "react";
import { isCapacitorNativeApp } from "@/app/lib/native-app";
import {
  getNativeSplashTimings,
  markNativeSplashShown,
  prefersReducedMotion,
  shouldShowNativeSplash,
} from "@/app/lib/native-splash";

const SPLASH_SRC = "/logo-splash.webp";

function hideNativeSplashScreen() {
  void import("@capacitor/splash-screen")
    .then(({ SplashScreen }) => SplashScreen.hide())
    .catch(() => {});
}

function preloadSplashImage(src, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const img = new window.Image();
    img.onload = () => {
      const decoded =
        typeof img.decode === "function" ? img.decode() : Promise.resolve();
      decoded.then(done).catch(done);
    };
    img.onerror = done;
    img.src = src;
    setTimeout(done, timeoutMs);
  });
}

/** Tras pintar el overlay blanco, quitar la splash nativa fija. */
function hideNativeAfterOverlayPaint() {
  return new Promise((resolve) => {
    const run = () => {
      hideNativeSplashScreen();
      resolve();
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        setTimeout(run, 50);
      });
    } else {
      setTimeout(run, 50);
    }
  });
}

/**
 * Splash animado (WebP) solo en app Capacitor, arranque en frío.
 * No se monta en la web normal ni con prefers-reduced-motion.
 */
export default function NativeSplash() {
  const [phase, setPhase] = useState("boot"); // boot | show | fading | done

  useEffect(() => {
    if (!isCapacitorNativeApp()) {
      setPhase("done");
      return undefined;
    }

    if (prefersReducedMotion()) {
      hideNativeSplashScreen();
      setPhase("done");
      return undefined;
    }

    if (
      !shouldShowNativeSplash({
        isNative: true,
        storage: sessionStorage,
      })
    ) {
      hideNativeSplashScreen();
      setPhase("done");
      return undefined;
    }

    markNativeSplashShown(sessionStorage);

    const { animMs, fadeMs, maxMs, preloadMs } = getNativeSplashTimings(false);
    const mountedAt = Date.now();
    let fadeStarted = false;
    let shownAt = null;
    let animDone = false;
    let pageReady =
      typeof document !== "undefined" && document.readyState === "complete";
    let fadeTimer;
    let animTimer;
    let maxTimer;
    let pollTimer;
    let paintHideTimer;
    let cancelled = false;

    const beginFade = () => {
      if (fadeStarted || cancelled) return;
      fadeStarted = true;
      setPhase("fading");
      fadeTimer = setTimeout(() => {
        if (!cancelled) setPhase("done");
      }, fadeMs);
    };

    const tryFinish = () => {
      if (fadeStarted || cancelled) return;
      if (animDone && pageReady) beginFade();
    };

    const onReady = () => {
      pageReady = true;
      tryFinish();
    };

    if (!pageReady && typeof window !== "undefined") {
      window.addEventListener("load", onReady);
    }

    pollTimer = setInterval(() => {
      if (typeof document !== "undefined" && document.readyState === "complete") {
        onReady();
        clearInterval(pollTimer);
      }
    }, 100);

    maxTimer = setTimeout(() => {
      beginFade();
    }, maxMs);

    void preloadSplashImage(SPLASH_SRC, preloadMs).then(() => {
      if (cancelled) return;
      shownAt = Date.now();
      setPhase("show");
      // Overlay blanco ya en pantalla → entonces quitar splash nativa.
      void hideNativeAfterOverlayPaint();
      const wait = Math.max(0, animMs - (Date.now() - shownAt));
      animTimer = setTimeout(() => {
        animDone = true;
        tryFinish();
      }, wait);
    });

    return () => {
      cancelled = true;
      clearTimeout(animTimer);
      clearTimeout(fadeTimer);
      clearTimeout(maxTimer);
      clearTimeout(paintHideTimer);
      clearInterval(pollTimer);
      if (typeof window !== "undefined") {
        window.removeEventListener("load", onReady);
      }
      void mountedAt;
    };
  }, []);

  if (phase === "boot" || phase === "done") return null;
  if (!isCapacitorNativeApp()) return null;

  const fading = phase === "fading";
  const fadeMs = getNativeSplashTimings(false).fadeMs;

  return (
    <div
      aria-hidden="true"
      data-native-splash=""
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 2147483000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "#ffffff",
        opacity: fading ? 0 : 1,
        transition: `opacity ${fadeMs}ms ease`,
        pointerEvents: "none",
      }}
    >
      <img
        src={SPLASH_SRC}
        alt=""
        aria-hidden="true"
        width={480}
        height={410}
        decoding="async"
        style={{
          width: "min(72vw, 300px)",
          height: "auto",
          display: "block",
        }}
      />
    </div>
  );
}
