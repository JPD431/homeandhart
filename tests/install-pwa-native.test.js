import { afterEach, describe, expect, it, vi } from "vitest";
import { isCapacitorNativeApp } from "@/app/lib/native-app";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("InstallPWA usa isCapacitorNativeApp", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("detecta app nativa igual que native-app.js", () => {
    vi.stubGlobal("window", {
      Capacitor: { isNativePlatform: () => true },
    });
    expect(isCapacitorNativeApp()).toBe(true);
  });

  it("InstallPWA importa la detección desde app/lib/native-app", () => {
    const src = readFileSync(
      join(process.cwd(), "app/components/InstallPWA.js"),
      "utf8",
    );
    expect(src).toMatch(/from ["']@\/app\/lib\/native-app["']/);
    expect(src).toMatch(/isCapacitorNativeApp\(\)/);
  });
});
