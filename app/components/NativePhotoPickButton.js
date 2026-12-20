"use client";

import { useEffect, useState } from "react";
import { isCapacitorNativeApp } from "@/app/lib/native-app";
import { pickPhoto } from "@/app/lib/native-features";

/**
 * Ofrece cámara/galería solo en app Capacitor. El input file sigue disponible.
 */
export default function NativePhotoPickButton({
  onFile,
  label = "Usar cámara o galería",
  className = "",
  style,
}) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(isCapacitorNativeApp());
  }, []);

  if (!visible) return null;

  return (
    <button
      type="button"
      className={className}
      style={style}
      onClick={async () => {
        const file = await pickPhoto();
        if (file) onFile?.(file);
      }}
    >
      {label}
    </button>
  );
}
