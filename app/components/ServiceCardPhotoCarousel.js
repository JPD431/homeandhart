"use client";

import Link from "@/app/components/LocaleLink";
import { useCallback, useEffect, useRef, useState } from "react";
import PhotoArchProgressBar from "@/app/components/PhotoArchProgressBar";
import ServicePhotoPlaceholder from "@/app/components/ServicePhotoPlaceholder";
import {
  PHOTO_COVER_CLASS,
  PHOTO_SIZE,
  photoArchStyle,
  photoFrameStyle,
} from "@/app/lib/photo-arch-shape";

/**
 * Carrusel de fotos para ServiceCard (/buscar + wizard preview).
 * Flechas y barra NO propagan clic al contenedor padre (enlace al anuncio).
 */
export default function ServiceCardPhotoCarousel({
  photos = [],
  vertical = "alojamiento",
  href = null,
  isPreview = false,
  className = "",
  children = null,
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [preloadedIndices, setPreloadedIndices] = useState(() => new Set([0]));
  const [brokenUrls, setBrokenUrls] = useState(() => new Set());
  const touchStartX = useRef(null);

  const visiblePhotos = (Array.isArray(photos) ? photos : []).filter(
    (url) =>
      typeof url === "string" &&
      url.trim().length > 0 &&
      !brokenUrls.has(url),
  );
  const count = visiblePhotos.length;
  const hasCarousel = count > 1;

  const markInteracted = useCallback(() => {
    setHasInteracted(true);
  }, []);

  const preloadIndex = useCallback(
    (index) => {
      if (index < 0 || index >= count) return;
      setPreloadedIndices((prev) => {
        if (prev.has(index)) return prev;
        const next = new Set(prev);
        next.add(index);
        return next;
      });
    },
    [count],
  );

  const goTo = useCallback(
    (index) => {
      if (count <= 1) return;
      markInteracted();
      const wrapped = ((index % count) + count) % count;
      setActiveIndex(wrapped);
      preloadIndex(wrapped);
      preloadIndex((wrapped + 1) % count);
    },
    [count, markInteracted, preloadIndex],
  );

  const goPrev = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      goTo(activeIndex - 1);
    },
    [activeIndex, goTo],
  );

  const goNext = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      goTo(activeIndex + 1);
    },
    [activeIndex, goTo],
  );

  const safeIndex = count === 0 ? 0 : Math.min(activeIndex, count - 1);

  useEffect(() => {
    if (!hasInteracted || count <= 1) return;
    const next = (safeIndex + 1) % count;
    const img = new window.Image();
    img.src = visiblePhotos[next];
  }, [safeIndex, count, hasInteracted, visiblePhotos]);

  const handleTouchStart = (e) => {
    touchStartX.current = e.changedTouches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e) => {
    if (touchStartX.current == null || count <= 1) return;
    const delta = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 40) return;
    e.stopPropagation();
    markInteracted();
    if (delta > 0) goTo(activeIndex - 1);
    else goTo(activeIndex + 1);
  };

  const markBroken = useCallback((url) => {
    setBrokenUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  }, []);

  const archContainerStyle = {
    ...photoArchStyle("card"),
    ...photoFrameStyle("card", PHOTO_SIZE.cardMaxHeight),
  };

  const photoLayer =
    count > 0 ? (
      visiblePhotos.map((url, i) =>
        preloadedIndices.has(i) ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={`${url}-${i}`}
            src={url}
            alt=""
            loading={i === 0 ? "lazy" : "eager"}
            decoding="async"
            className={`${PHOTO_COVER_CLASS} transition-opacity duration-200`}
            style={{
              opacity: i === safeIndex ? 1 : 0,
              pointerEvents: "none",
            }}
            onError={() => markBroken(url)}
          />
        ) : null,
      )
    ) : (
      <ServicePhotoPlaceholder
        vertical={vertical}
        className="absolute inset-0"
        emojiClassName="relative text-3xl opacity-45"
      />
    );

  return (
    <div className={`shrink-0 ${className}`}>
      <div
        className="group/card-photo relative w-full"
        style={archContainerStyle}
        onTouchStart={hasCarousel ? handleTouchStart : undefined}
        onTouchEnd={hasCarousel ? handleTouchEnd : undefined}
      >
        {href && !isPreview ? (
          <Link
            href={href}
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-0 z-0 block"
            aria-label="Ver anuncio"
          >
            {photoLayer}
          </Link>
        ) : (
          <div className="absolute inset-0 z-0">{photoLayer}</div>
        )}

        {children}

        {hasCarousel ? (
          <>
            <button
              type="button"
              onClick={goPrev}
              className="absolute left-1.5 top-1/2 z-[5] flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-sm font-bold text-[#333] shadow-sm transition-opacity opacity-100 md:opacity-0 md:group-hover/card-photo:opacity-100"
              aria-label="Foto anterior"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={goNext}
              className="absolute right-1.5 top-1/2 z-[5] flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-sm font-bold text-[#333] shadow-sm transition-opacity opacity-100 md:opacity-0 md:group-hover/card-photo:opacity-100"
              aria-label="Foto siguiente"
            >
              ›
            </button>
          </>
        ) : null}
      </div>
      {hasCarousel ? (
        <PhotoArchProgressBar
          count={count}
          activeIndex={safeIndex}
          vertical={vertical}
          className="mt-1 px-0.5"
        />
      ) : null}
    </div>
  );
}
