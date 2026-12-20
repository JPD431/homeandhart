import { afterEach, describe, expect, it, vi } from "vitest";
import { isCapacitorNativeApp } from "@/app/components/InstallPWA";

describe("isCapacitorNativeApp", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("false sin window.Capacitor", () => {
    vi.stubGlobal("window", {});
    expect(isCapacitorNativeApp()).toBe(false);
  });

  it("false si isNativePlatform no es true", () => {
    vi.stubGlobal("window", {
      Capacitor: { isNativePlatform: () => false },
    });
    expect(isCapacitorNativeApp()).toBe(false);
  });

  it("true si Capacitor.isNativePlatform() === true", () => {
    vi.stubGlobal("window", {
      Capacitor: { isNativePlatform: () => true },
    });
    expect(isCapacitorNativeApp()).toBe(true);
  });
});
