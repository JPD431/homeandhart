"use client";

import { getServiceCardTheme } from "@/app/lib/service-card-display";
import { getVerticalEmoji } from "@/app/lib/vertical-emojis";

/**
 * Placeholder de marca cuando un anuncio no tiene foto (o la URL falla).
 * @param {{
 *   vertical?: string,
 *   className?: string,
 *   style?: React.CSSProperties,
 *   emojiClassName?: string,
 * }} props
 */
export default function ServicePhotoPlaceholder({
  vertical = "alojamiento",
  className = "",
  style = {},
  emojiClassName = "text-3xl opacity-45",
}) {
  const theme = getServiceCardTheme(vertical);
  return (
    <div
      className={`flex h-full w-full items-center justify-center ${className}`}
      style={{
        background: theme.gradient || theme.light || "#e8f0fb",
        ...style,
      }}
      aria-hidden
    >
      <span className={emojiClassName}>{getVerticalEmoji(vertical)}</span>
    </div>
  );
}
