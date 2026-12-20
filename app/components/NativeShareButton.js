"use client";

import { useEffect, useState } from "react";
import { canShareContent, shareContent } from "@/app/lib/native-features";

/**
 * Botón Compartir: solo si app nativa o navigator.share.
 */
export default function NativeShareButton({
  title = "",
  text = "",
  url = "",
  label = "Compartir",
  ariaLabel,
  className = "",
  style,
  children,
  onShared,
  onClick,
}) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(canShareContent());
  }, []);

  if (!visible) return null;

  return (
    <button
      type="button"
      className={className}
      style={style}
      aria-label={ariaLabel || (typeof label === "string" ? label : undefined)}
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick?.(e);
        const result = await shareContent({ title, text, url });
        if (result.ok && !result.cancelled) onShared?.(result);
      }}
    >
      {children ?? label}
    </button>
  );
}
