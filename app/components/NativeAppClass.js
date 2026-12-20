"use client";

import { useEffect } from "react";
import {
  applyNativeAppHtmlClass,
  removeNativeAppHtmlClass,
} from "@/app/lib/native-app";
import { setupNativeStatusBar } from "@/app/lib/native-features";

/**
 * Marca <html> con native-app y configura la status bar solo en Capacitor.
 */
export default function NativeAppClass() {
  useEffect(() => {
    const applied = applyNativeAppHtmlClass();
    if (!applied) return undefined;
    void setupNativeStatusBar();
    return () => {
      removeNativeAppHtmlClass();
    };
  }, []);

  return null;
}
