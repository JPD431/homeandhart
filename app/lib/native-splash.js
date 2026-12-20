/** Flag de sesión: splash animado solo en arranque en frío. */
export const NATIVE_SPLASH_SESSION_KEY = "hh-native-splash-shown";

/** Tiempo que el overlay se mantiene visible desde que se muestra (ms). */
export const NATIVE_SPLASH_ANIM_MS = 1500;

/** Fundido de salida (ms). */
export const NATIVE_SPLASH_FADE_MS = 250;

/** Tope absoluto desde el montaje (ms). */
export const NATIVE_SPLASH_MAX_MS = 3000;

/** Espera máxima a decodificar el WebP antes de mostrar el overlay (ms). */
export const NATIVE_SPLASH_PRELOAD_MS = 800;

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
 * Con reduced-motion el overlay no se muestra (animMs 0).
 * @returns {{ animMs: number, fadeMs: number, maxMs: number, preloadMs: number }}
 */
export function getNativeSplashTimings(reduced = false) {
  if (reduced) {
    return {
      animMs: 0,
      fadeMs: 0,
      maxMs: NATIVE_SPLASH_MAX_MS,
      preloadMs: 0,
    };
  }
  return {
    animMs: NATIVE_SPLASH_ANIM_MS,
    fadeMs: NATIVE_SPLASH_FADE_MS,
    maxMs: NATIVE_SPLASH_MAX_MS,
    preloadMs: NATIVE_SPLASH_PRELOAD_MS,
  };
}
