import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/lib/native-app", () => ({
  isCapacitorNativeApp: vi.fn(() => false),
}));

const hapticNotification = vi.fn();
const hapticImpact = vi.fn();
const shareNative = vi.fn();
const getPhoto = vi.fn();
const setStyle = vi.fn();
const setBackgroundColor = vi.fn();

vi.mock("@capacitor/haptics", () => ({
  Haptics: {
    notification: hapticNotification,
    impact: hapticImpact,
  },
  NotificationType: { Success: "SUCCESS" },
  ImpactStyle: { Light: "LIGHT" },
}));

vi.mock("@capacitor/share", () => ({
  Share: { share: shareNative },
}));

vi.mock("@capacitor/camera", () => ({
  Camera: { getPhoto },
  CameraResultType: { Uri: "uri" },
  CameraSource: { Prompt: "PROMPT" },
}));

vi.mock("@capacitor/status-bar", () => ({
  StatusBar: { setStyle, setBackgroundColor },
  Style: { Light: "LIGHT", Dark: "DARK" },
}));

import { isCapacitorNativeApp } from "@/app/lib/native-app";
import {
  canShareContent,
  hapticLight,
  hapticSuccess,
  pickPhoto,
  setupNativeStatusBar,
  shareContent,
} from "@/app/lib/native-features";

describe("native-features", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isCapacitorNativeApp.mockReturnValue(false);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fuera de la app no llama a plugins de haptics / status bar / camera", async () => {
    await hapticSuccess();
    await hapticLight();
    await setupNativeStatusBar();
    const photo = await pickPhoto();

    expect(photo).toBeNull();
    expect(hapticNotification).not.toHaveBeenCalled();
    expect(hapticImpact).not.toHaveBeenCalled();
    expect(setStyle).not.toHaveBeenCalled();
    expect(getPhoto).not.toHaveBeenCalled();
  });

  it("canShareContent es true con navigator.share en web", () => {
    vi.stubGlobal("navigator", { share: vi.fn() });
    expect(canShareContent()).toBe(true);
  });

  it("canShareContent es false sin share ni app nativa", () => {
    vi.stubGlobal("navigator", {});
    expect(canShareContent()).toBe(false);
  });

  it("shareContent en web usa navigator.share y no Share nativo", async () => {
    const webShare = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { share: webShare });
    vi.stubGlobal("window", { location: { origin: "https://homeandheart.es" } });

    const result = await shareContent({
      title: "T",
      text: "Hola",
      url: "/proveedor/1",
    });

    expect(result).toEqual({ ok: true, method: "web-share" });
    expect(webShare).toHaveBeenCalledWith({
      title: "T",
      text: "Hola",
      url: "https://homeandheart.es/proveedor/1",
    });
    expect(shareNative).not.toHaveBeenCalled();
  });

  it("en app nativa usa plugins", async () => {
    isCapacitorNativeApp.mockReturnValue(true);
    hapticNotification.mockResolvedValue(undefined);
    hapticImpact.mockResolvedValue(undefined);
    shareNative.mockResolvedValue(undefined);
    setStyle.mockResolvedValue(undefined);
    setBackgroundColor.mockResolvedValue(undefined);
    getPhoto.mockResolvedValue({
      webPath: "capacitor://localhost/photo.jpg",
      format: "jpeg",
    });

    const blob = new Blob(["x"], { type: "image/jpeg" });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        blob: async () => blob,
      }),
    );
    vi.stubGlobal("window", {
      Capacitor: { isNativePlatform: () => true },
      location: { origin: "https://homeandheart.es" },
    });

    await hapticSuccess();
    await hapticLight();
    await setupNativeStatusBar();
    const shareResult = await shareContent({
      title: "Home&Heart",
      text: "Perfil",
      url: "/proveedor/abc",
    });
    const file = await pickPhoto();

    expect(hapticNotification).toHaveBeenCalledWith({ type: "SUCCESS" });
    expect(hapticImpact).toHaveBeenCalledWith({ style: "LIGHT" });
    expect(setStyle).toHaveBeenCalledWith({ style: "LIGHT" });
    expect(shareNative).toHaveBeenCalled();
    expect(shareResult.method).toBe("native");
    expect(getPhoto).toHaveBeenCalled();
    expect(file).toBeInstanceOf(File);
    expect(file.name).toMatch(/^photo-/);
  });
});
