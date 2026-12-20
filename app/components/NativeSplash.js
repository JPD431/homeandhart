"use client";

import { useEffect, useState } from "react";
import { isCapacitorNativeApp } from "@/app/lib/native-app";
import {
  getNativeSplashTimings,
  markNativeSplashShown,
  prefersReducedMotion,
  shouldShowNativeSplash,
} from "@/app/lib/native-splash";

const HOUSE_SVG = (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 1024 1024"
    width="64"
    height="64"
    aria-hidden="true"
    focusable="false"
  >
    <g transform="translate(512 520)">
      <path
        fill="#1d4f91"
        stroke="#1d4f91"
        strokeWidth="36"
        strokeLinejoin="round"
        d="M -330 -20 L -20 -310 Q 0 -328 20 -310 L 140 -198 L 140 -300 L 230 -300 L 230 -116 L 330 -20 L 330 -20 L 270 -20 L 270 270 Q 270 310 230 310 L -230 310 Q -270 310 -270 270 L -270 -20 Z"
      />
      <g transform="translate(0 25) scale(1.4)">
        <path
          fill="none"
          stroke="#ffffff"
          strokeWidth="30"
          strokeLinejoin="round"
          strokeLinecap="round"
          d="M 0 175 C -150 70 -165 -10 -112 -55 C -66 -92 -16 -66 0 -28 C 16 -66 66 -92 112 -55 C 165 -10 150 70 0 175 Z"
        />
      </g>
    </g>
  </svg>
);

/**
 * Splash animado solo en app Capacitor (arranque en frío).
 * No se monta en la web normal.
 */
export default function NativeSplash() {
  const [phase, setPhase] = useState("boot"); // boot | show | fading | done

  useEffect(() => {
    if (!isCapacitorNativeApp()) {
      setPhase("done");
      return undefined;
    }
    if (
      !shouldShowNativeSplash({
        isNative: true,
        storage: sessionStorage,
      })
    ) {
      setPhase("done");
      void import("@capacitor/splash-screen")
        .then(({ SplashScreen }) => SplashScreen.hide())
        .catch(() => {});
      return undefined;
    }

    markNativeSplashShown(sessionStorage);
    setPhase("show");

    const reduced = prefersReducedMotion();
    const { animMs, fadeMs, maxMs } = getNativeSplashTimings(reduced);
    const started = Date.now();
    let fadeStarted = false;
    let animDone = animMs <= 0;
    let pageReady = typeof document !== "undefined" && document.readyState === "complete";
    let fadeTimer;
    let maxTimer;
    let pollTimer;

    const hideNative = () => {
      void import("@capacitor/splash-screen")
        .then(({ SplashScreen }) => SplashScreen.hide())
        .catch(() => {});
    };
    hideNative();

    const beginFade = () => {
      if (fadeStarted) return;
      fadeStarted = true;
      setPhase("fading");
      fadeTimer = setTimeout(() => setPhase("done"), fadeMs);
    };

    const tryFinish = () => {
      if (fadeStarted) return;
      if (animDone && pageReady) beginFade();
    };

    const animTimer = setTimeout(() => {
      animDone = true;
      tryFinish();
    }, animMs);

    const onReady = () => {
      pageReady = true;
      tryFinish();
    };
    if (!pageReady && typeof document !== "undefined") {
      if (document.readyState === "complete") onReady();
      else window.addEventListener("load", onReady);
    }

    maxTimer = setTimeout(() => {
      beginFade();
    }, Math.max(0, maxMs - (Date.now() - started)));

    // Por si readyState cambia sin evento load en algunos WebViews
    pollTimer = setInterval(() => {
      if (typeof document !== "undefined" && document.readyState === "complete") {
        onReady();
        clearInterval(pollTimer);
      }
    }, 100);

    return () => {
      clearTimeout(animTimer);
      clearTimeout(fadeTimer);
      clearTimeout(maxTimer);
      clearInterval(pollTimer);
      window.removeEventListener("load", onReady);
    };
  }, []);

  if (phase === "boot" || phase === "done") return null;
  if (!isCapacitorNativeApp()) return null;

  const reduced =
    typeof window !== "undefined" ? prefersReducedMotion() : false;
  const fading = phase === "fading";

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
        transition: `opacity ${getNativeSplashTimings(reduced).fadeMs}ms ease`,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 14,
          opacity: reduced ? 1 : undefined,
          animation: reduced
            ? undefined
            : "hh-native-splash-in 1.4s ease forwards",
        }}
      >
        <div
          style={{
            transformOrigin: "center",
            animation: reduced
              ? undefined
              : "hh-native-splash-logo 0.9s ease forwards",
          }}
        >
          {HOUSE_SVG}
        </div>
        <span
          style={{
            fontFamily: "Georgia, 'Times New Roman', Times, serif",
            fontSize: 28,
            fontWeight: 700,
            letterSpacing: "-0.02em",
            lineHeight: 1.2,
            color: "#111111",
            whiteSpace: "nowrap",
            opacity: reduced ? 1 : 0,
            animation: reduced
              ? undefined
              : "hh-native-splash-word 0.7s ease 0.35s forwards",
          }}
        >
          Home
          <span style={{ color: "#1d4f91", fontStyle: "italic" }}>&</span>
          Heart
        </span>
      </div>
      <style>{`
        @keyframes hh-native-splash-in {
          from { opacity: 0; transform: scale(0.9); }
          to { opacity: 1; transform: scale(1); }
        }
        @keyframes hh-native-splash-logo {
          from { opacity: 0; transform: scale(0.9); }
          to { opacity: 1; transform: scale(1); }
        }
        @keyframes hh-native-splash-word {
          from { opacity: 0; transform: translateX(6px); }
          to { opacity: 1; transform: translateX(0); }
        }
      `}</style>
    </div>
  );
}
