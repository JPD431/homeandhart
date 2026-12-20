import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyNativeAppHtmlClass,
  isCapacitorNativeApp,
  removeNativeAppHtmlClass,
} from "@/app/lib/native-app";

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

describe("applyNativeAppHtmlClass", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("añade native-app a <html> solo en app nativa", () => {
    const classList = {
      add: vi.fn(),
      remove: vi.fn(),
    };
    vi.stubGlobal("window", {
      Capacitor: { isNativePlatform: () => true },
    });
    vi.stubGlobal("document", {
      documentElement: { classList },
    });

    expect(applyNativeAppHtmlClass()).toBe(true);
    expect(classList.add).toHaveBeenCalledWith("native-app");

    removeNativeAppHtmlClass();
    expect(classList.remove).toHaveBeenCalledWith("native-app");
  });

  it("no añade la clase en navegador", () => {
    const classList = {
      add: vi.fn(),
      remove: vi.fn(),
    };
    vi.stubGlobal("window", {
      Capacitor: { isNativePlatform: () => false },
    });
    vi.stubGlobal("document", {
      documentElement: { classList },
    });

    expect(applyNativeAppHtmlClass()).toBe(false);
    expect(classList.add).not.toHaveBeenCalled();
  });
});
