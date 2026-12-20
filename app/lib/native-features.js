import { isCapacitorNativeApp } from "@/app/lib/native-app";

/**
 * ¿Hay API de compartir nativa o Web Share?
 * (No cuenta el fallback de portapapeles.)
 */
export function canShareContent() {
  if (isCapacitorNativeApp()) return true;
  return (
    typeof navigator !== "undefined" && typeof navigator.share === "function"
  );
}

/** Vibración de éxito (reserva/pago). No-op fuera de la app. */
export async function hapticSuccess() {
  if (!isCapacitorNativeApp()) return;
  try {
    const { Haptics, NotificationType } = await import("@capacitor/haptics");
    await Haptics.notification({ type: NotificationType.Success });
  } catch {
    /* ignore */
  }
}

/** Toque ligero. No-op fuera de la app. */
export async function hapticLight() {
  if (!isCapacitorNativeApp()) return;
  try {
    const { Haptics, ImpactStyle } = await import("@capacitor/haptics");
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch {
    /* ignore */
  }
}

/**
 * Comparte título/texto/url.
 * App → @capacitor/share; web → navigator.share; si no, portapapeles.
 * @param {{ title?: string, text?: string, url?: string }} opts
 * @returns {Promise<{ ok: boolean, method?: string, cancelled?: boolean }>}
 */
export async function shareContent(opts = {}) {
  const title = opts.title || "";
  const text = opts.text || "";
  let url = opts.url || "";
  if (
    url &&
    !/^https?:\/\//i.test(url) &&
    typeof window !== "undefined" &&
    window.location?.origin
  ) {
    url = `${window.location.origin}${url.startsWith("/") ? "" : "/"}${url}`;
  }

  if (isCapacitorNativeApp()) {
    try {
      const { Share } = await import("@capacitor/share");
      await Share.share({
        title: title || undefined,
        text: text || undefined,
        url: url || undefined,
        dialogTitle: title || undefined,
      });
      return { ok: true, method: "native" };
    } catch (err) {
      if (err?.message?.includes("cancel") || err?.code === "SHARE_CANCELLED") {
        return { ok: false, cancelled: true };
      }
      /* fall through to web / clipboard */
    }
  }

  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({
        title: title || undefined,
        text: text || undefined,
        url: url || undefined,
      });
      return { ok: true, method: "web-share" };
    } catch (err) {
      if (err?.name === "AbortError") {
        return { ok: false, cancelled: true };
      }
    }
  }

  const payload = [text, url].filter(Boolean).join("\n") || title;
  if (!payload) return { ok: false };

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(payload);
      return { ok: true, method: "clipboard" };
    }
  } catch {
    /* ignore */
  }

  try {
    const el = document.createElement("textarea");
    el.value = payload;
    el.setAttribute("readonly", "");
    el.style.position = "fixed";
    el.style.left = "-9999px";
    document.body.appendChild(el);
    el.select();
    document.execCommand("copy");
    document.body.removeChild(el);
    return { ok: true, method: "clipboard" };
  } catch {
    return { ok: false };
  }
}

/**
 * Foto desde cámara/galería (solo app nativa). Devuelve File o null.
 * @returns {Promise<File|null>}
 */
export async function pickPhoto() {
  if (!isCapacitorNativeApp()) return null;
  try {
    const { Camera, CameraResultType, CameraSource } = await import(
      "@capacitor/camera"
    );
    const photo = await Camera.getPhoto({
      quality: 85,
      allowEditing: false,
      resultType: CameraResultType.Uri,
      source: CameraSource.Prompt,
    });
    const path = photo.webPath || photo.path;
    if (!path) return null;
    const res = await fetch(path);
    const blob = await res.blob();
    const ext = (photo.format || "jpeg").replace(/^\./, "");
    const mime = blob.type || `image/${ext === "jpg" ? "jpeg" : ext}`;
    return new File([blob], `photo-${Date.now()}.${ext}`, { type: mime });
  } catch {
    return null;
  }
}

/**
 * Barra de estado: texto oscuro sobre fondo blanco (solo app nativa).
 */
export async function setupNativeStatusBar() {
  if (!isCapacitorNativeApp()) return;
  try {
    const { StatusBar, Style } = await import("@capacitor/status-bar");
    // Style.Light = texto oscuro (fondos claros). Naming confuso de Capacitor.
    await StatusBar.setStyle({ style: Style.Light });
    try {
      await StatusBar.setBackgroundColor({ color: "#ffffff" });
    } catch {
      /* iOS puede no soportar backgroundColor */
    }
  } catch {
    /* ignore */
  }
}
