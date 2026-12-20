/** Flag de sesión: splash animado solo en arranque en frío. */
export const NATIVE_SPLASH_SESSION_KEY = "hh-native-splash-shown";

/** Duración máxima de la animación de marca (ms). */
export const NATIVE_SPLASH_ANIM_MS = 1400;

/** Fundido de salida (ms). */
export const NATIVE_SPLASH_FADE_MS = 250;

/** Tope absoluto en pantalla (ms), animación + espera de ready. */
export const NATIVE_SPLASH_MAX_MS = 2000;

/**
 * ¿Mostrar el overlay animado?
 * Solo app nativa y si no se ha mostrado en esta sesión.
 */
export function shouldShowNativeSplash({
  isNative,
  storage = typeof sessionStorage !== "undefined" ? sessionStorage : null,
} = {}) {
  if (!isNative) return false;
  try {
    return storage?.getItem(NATIVE_SPLASH_SESSION_KEY) !== "1";
  } catch {
    return true;
  }
}

export function markNativeSplashShown(
  storage = typeof sessionStorage !== "undefined" ? sessionStorage : null,
) {
  try {
    storage?.setItem(NATIVE_SPLASH_SESSION_KEY, "1");
  } catch {
    /* ignore */
  }
}

export function prefersReducedMotion() {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * Tiempos de animación / fundido según reduced-motion.
 * @returns {{ animMs: number, fadeMs: number, maxMs: number }}
 */
export function getNativeSplashTimings(reduced = false) {
  if (reduced) {
    return { animMs: 0, fadeMs: 150, maxMs: NATIVE_SPLASH_MAX_MS };
  }
  return {
    animMs: NATIVE_SPLASH_ANIM_MS,
    fadeMs: NATIVE_SPLASH_FADE_MS,
    maxMs: NATIVE_SPLASH_MAX_MS,
  };
}
