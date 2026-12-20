"use client";

import { useEffect } from "react";
import {
  applyNativeAppHtmlClass,
  removeNativeAppHtmlClass,
} from "@/app/lib/native-app";

/**
 * Marca <html> con la clase native-app solo dentro de Capacitor.
 * En navegador no hace nada.
 */
export default function NativeAppClass() {
  useEffect(() => {
    const applied = applyNativeAppHtmlClass();
    if (!applied) return undefined;
    return () => {
      removeNativeAppHtmlClass();
    };
  }, []);

  return null;
}
