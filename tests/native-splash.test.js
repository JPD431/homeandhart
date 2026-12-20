import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  NATIVE_SPLASH_MAX_MS,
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

  it("el tope en pantalla es 2 s", () => {
    expect(NATIVE_SPLASH_MAX_MS).toBe(2000);
    expect(getNativeSplashTimings(false).maxMs).toBe(2000);
    expect(getNativeSplashTimings(true).maxMs).toBe(2000);
    expect(getNativeSplashTimings(true).animMs).toBe(0);
  });
});

describe("NativeSplash componente", () => {
  it("no renderiza fuera de la app (guarda isCapacitorNativeApp)", () => {
    const src = readFileSync(
      join(process.cwd(), "app/components/NativeSplash.js"),
      "utf8",
    );
    expect(src).toMatch(/isCapacitorNativeApp/);
    expect(src).toMatch(/shouldShowNativeSplash/);
    expect(src).toMatch(/SplashScreen\.hide/);
    expect(src).toMatch(/aria-hidden/);
    expect(src).toMatch(/hh-native-splash-shown|NATIVE_SPLASH_SESSION_KEY|markNativeSplashShown/);
    expect(src).toMatch(/2000|NATIVE_SPLASH_MAX_MS|maxMs/);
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
