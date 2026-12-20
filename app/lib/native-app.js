/**
 * ¿La página corre dentro de la app Capacitor (iOS/Android)?
 * Capacitor inyecta window.Capacitor; no hace falta importar @capacitor/core.
 */
export function isCapacitorNativeApp() {
  if (typeof window === "undefined") return false;
  try {
    return window.Capacitor?.isNativePlatform?.() === true;
  } catch {
    return false;
  }
}

const NATIVE_APP_CLASS = "native-app";

/**
 * Añade la clase `native-app` a <html> si estamos en Capacitor nativo.
 * @returns {boolean} true si se aplicó la clase
 */
export function applyNativeAppHtmlClass() {
  if (typeof document === "undefined") return false;
  if (!isCapacitorNativeApp()) return false;
  document.documentElement.classList.add(NATIVE_APP_CLASS);
  return true;
}

/**
 * Quita la clase `native-app` de <html>.
 */
export function removeNativeAppHtmlClass() {
  if (typeof document === "undefined") return;
  document.documentElement.classList.remove(NATIVE_APP_CLASS);
}
