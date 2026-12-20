import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  NATIVE_SPLASH_ANIM_MS,
  NATIVE_SPLASH_FADE_MS,
  NATIVE_SPLASH_MAX_MS,
  NATIVE_SPLASH_PRELOAD_MS,
  NATIVE_SPLASH_SESSION_KEY,
  getNativeSplashTimings,
  markNativeSplashShown,
  shouldShowNativeSplash,
} from "@/app/lib/native-splash";

function memoryStorage(initial = {}) {
  const store = { ...initial };
  return {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => {
      store[k] = String(v);
    },
  };
}

describe("native-splash helpers", () => {
  it("no muestra fuera de la app nativa", () => {
    const storage = memoryStorage();
    expect(shouldShowNativeSplash({ isNative: false, storage })).toBe(false);
  });

  it("usa el flag de sesión para no repetir", () => {
    const storage = memoryStorage();
    expect(shouldShowNativeSplash({ isNative: true, storage })).toBe(true);
    markNativeSplashShown(storage);
    expect(storage.getItem(NATIVE_SPLASH_SESSION_KEY)).toBe("1");
    expect(shouldShowNativeSplash({ isNative: true, storage })).toBe(false);
  });

  it("tiempos: animación 1,5 s, fundido 250 ms, tope 3 s", () => {
    expect(NATIVE_SPLASH_ANIM_MS).toBe(1500);
    expect(NATIVE_SPLASH_FADE_MS).toBe(250);
    expect(NATIVE_SPLASH_MAX_MS).toBe(3000);
    expect(NATIVE_SPLASH_PRELOAD_MS).toBe(800);
    const t = getNativeSplashTimings(false);
    expect(t.animMs).toBe(1500);
    expect(t.fadeMs).toBe(250);
    expect(t.maxMs).toBe(3000);
    expect(t.preloadMs).toBe(800);
  });

  it("con reduced-motion animMs es 0 (sin overlay)", () => {
    const t = getNativeSplashTimings(true);
    expect(t.animMs).toBe(0);
    expect(t.maxMs).toBe(3000);
  });
});

describe("NativeSplash componente", () => {
  it("usa logo-splash.webp y no renderiza fuera de la app", () => {
    expect(existsSync(join(process.cwd(), "public/logo-splash.webp"))).toBe(
      true,
    );
    const src = readFileSync(
      join(process.cwd(), "app/components/NativeSplash.js"),
      "utf8",
    );
    expect(src).toMatch(/isCapacitorNativeApp/);
    expect(src).toMatch(/shouldShowNativeSplash/);
    expect(src).toMatch(/SplashScreen\.hide/);
    expect(src).toMatch(/aria-hidden/);
    expect(src).toMatch(/logo-splash\.webp/);
    expect(src).toMatch(/prefersReducedMotion/);
    expect(src).toMatch(/NATIVE_SPLASH_MAX_MS|maxMs|3000/);
    expect(src).toMatch(/1500|animMs/);
  });

  it("oculta la splash nativa tras setPhase(show), no al montar el overlay", () => {
    const src = readFileSync(
      join(process.cwd(), "app/components/NativeSplash.js"),
      "utf8",
    );
    expect(src).toMatch(/setPhase\(["']show["']\)/);
    expect(src).toMatch(/hideNativeAfterOverlayPaint/);
    const showIdx = src.indexOf('setPhase("show")');
    const afterShowHideIdx = src.indexOf("hideNativeAfterOverlayPaint", showIdx);
    expect(showIdx).toBeGreaterThan(-1);
    expect(afterShowHideIdx).toBeGreaterThan(showIdx);
    // Tras marcar la sesión, el hide del camino overlay va vía hideNativeAfterOverlayPaint.
    const markIdx = src.indexOf("markNativeSplashShown(sessionStorage)");
    const betweenMarkAndShow = src.slice(markIdx, showIdx);
    expect(betweenMarkAndShow).not.toMatch(/hideNativeSplashScreen\(\)/);
  });

  it("está montado en el layout junto a NativeAppClass", () => {
    const src = readFileSync(
      join(process.cwd(), "app/[lang]/layout.js"),
      "utf8",
    );
    expect(src).toMatch(/NativeSplash/);
    expect(src).toMatch(/NativeAppClass/);
  });
});
