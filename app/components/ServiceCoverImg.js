"use client";

import { useState } from "react";
import ServicePhotoPlaceholder from "@/app/components/ServicePhotoPlaceholder";

/**
 * Imagen de portada con fallback a placeholder si la URL falla o está vacía.
 */
export default function ServiceCoverImg({
  src,
  vertical = "alojamiento",
  className = "h-full w-full object-cover",
  placeholderClassName = "",
}) {
  const [broken, setBroken] = useState(false);
  const url = typeof src === "string" ? src.trim() : "";

  if (!url || broken) {
    return (
      <ServicePhotoPlaceholder
        vertical={vertical}
        className={placeholderClassName || "h-full w-full"}
        emojiClassName="text-3xl opacity-45"
      />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt=""
      className={className}
      onError={() => setBroken(true)}
    />
  );
}
