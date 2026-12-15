"use client";

import { useState } from "react";
import { BRAND } from "@/app/components/brand";

/**
 * Avatar de perfil con fallback a iniciales si la URL falla o está vacía.
 *
 * @param {object} props
 * @param {string|null|undefined} props.src
 * @param {string} [props.nombre]
 * @param {string} [props.apellido]
 * @param {string} [props.initials] — si se pasa, se usa tal cual
 * @param {number|string} [props.size=72]
 * @param {string} [props.alt]
 * @param {string} [props.title]
 * @param {string} [props.className]
 * @param {object} [props.style]
 * @param {string} [props.bgColor] — fondo de iniciales (marca por defecto)
 * @param {string} [props.textColor="#fff"]
 * @param {string} [props.imgClassName]
 * @param {string} [props.fallbackClassName]
 */
export function getProfileInitials(nombre, apellido) {
  const first = nombre?.trim()?.[0] ?? "";
  const last = apellido?.trim()?.[0] ?? "";
  return (first + last).toUpperCase() || "?";
}

export function isUsableProfilePhotoSrc(src) {
  if (typeof src !== "string") return false;
  const trimmed = src.trim();
  if (!trimmed) return false;
  if (trimmed === "null" || trimmed === "undefined") return false;
  return true;
}

export default function ProfileAvatar({
  src,
  nombre,
  apellido,
  initials: initialsProp,
  size = 72,
  alt = "",
  title,
  className = "",
  style,
  bgColor = BRAND.primary,
  textColor = "#fff",
  imgClassName = "rounded-full object-cover",
  fallbackClassName = "flex items-center justify-center rounded-full font-semibold",
}) {
  const [failed, setFailed] = useState(false);
  const usable = isUsableProfilePhotoSrc(src) && !failed;
  const initials =
    (initialsProp && String(initialsProp).trim()) ||
    getProfileInitials(nombre, apellido);

  const dim =
    typeof size === "number"
      ? { width: size, height: size }
      : { width: size, height: size };

  if (usable) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src.trim()}
        alt={alt}
        title={title}
        className={`shrink-0 ${imgClassName} ${className}`.trim()}
        style={{ ...dim, ...style }}
        onError={() => setFailed(true)}
      />
    );
  }

  const fontSize =
    typeof size === "number" ? Math.max(11, Math.round(size * 0.32)) : undefined;

  return (
    <span
      className={`shrink-0 ${fallbackClassName} ${className}`.trim()}
      title={title}
      style={{
        ...dim,
        backgroundColor: bgColor,
        color: textColor,
        fontSize,
        ...style,
      }}
      aria-label={alt || undefined}
      role={alt ? "img" : undefined}
    >
      {initials}
    </span>
  );
}
