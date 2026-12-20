import Link from "@/app/components/LocaleLink";
import { notFound } from "next/navigation";
import CalendarioDisponibilidad from "@/app/components/CalendarioDisponibilidad";
import FavoritoButton from "@/app/components/FavoritoButton";
import ReportarPerfilButton from "@/app/components/ReportarPerfilButton";
import ServiceAnuncioContentTranslated from "@/app/components/ServiceAnuncioContentTranslated";
import ProveedorPreguntarButton from "@/app/components/ProveedorPreguntarButton";
import ProveedorTipoBadge from "@/app/components/ProveedorTipoBadge";
import NativeShareButton from "@/app/components/NativeShareButton";
import { SERIF } from "@/app/components/brand";
import ProfileAvatar from "@/app/components/ProfileAvatar";
import {
  formatProviderPublicName,
  resolveProveedorPublicTipo,
} from "@/app/lib/provider-display";
import { shouldShowNruVerifiedBadge } from "@/app/lib/nru";
import {
  ProveedorBioText,
  ProveedorTranslateButton,
  ProveedorTranslateProvider,
  ServicioTituloText,
} from "./ProveedorTraduccion";
import {
  getPrecioConDescuento,
  isOfertaActiva,
} from "@/app/lib/ofertas";
import { normalizeCancelPolicy } from "@/app/lib/cancelacion-politica";
import { getReferenteInitial } from "@/app/lib/referencias";
import {
  computeProveedorRating,
  formatProveedorRatingAvg,
} from "@/app/lib/reviews";
import { getServiceDescription } from "@/app/lib/service-card-display";
import { getPublicSupabase } from "@/app/lib/supabase-public";
import { getVerificadoBadgeTooltip } from "@/app/lib/verification-copy";
import { translations } from "@/app/lib/i18n";
import { buildPageMetadata, resolveLang } from "@/app/lib/seo";

/** ISR: no pre-renderizar todos los proveedores en build. */
export const dynamic = "force-dynamic";

// Colors and non-translatable theme parts stay at module level
const VERTICAL_COLORS = {
  alojamiento: { color: "#1d4f91", light: "#e8f0fb" },
  ninos: { color: "#0e7a5c", light: "#e6f4f0" },
  mascotas: { color: "#c47d1a", light: "#fdf3e3" },
};

const GOLD = "#c8922a";

const PROFILES_PUBLIC_SELECT =
  "id, nombre, apellido, foto_perfil, foto_url, ciudad, location_zone, descripcion, idiomas, verificado, badge_respuesta, tiempo_respuesta_horas, role, anos_experiencia, fecha_registro, tipo_proveedor, nombre_comercial, suspendido_cancelaciones";

function getInitials(nombre, apellido) {
  const first = nombre?.trim()?.[0] ?? "";
  const last = apellido?.trim()?.[0] ?? "";
  return (first + last).toUpperCase() || "?";
}

function formatPrice(precio, suffix, tp) {
  if (precio == null || precio === "") return tp.consultar;
  return `${Number(precio)}€${suffix}`;
}

function formatEstanciaMinima(service, tp) {
  const n = service.estancia_minima;
  if (n == null || n === "" || Number(n) <= 0) return null;
  const count = Number(n);
  if (service.vertical === "alojamiento") {
    return `${tp.estanciaMin} ${count} ${count === 1 ? tp.nocheSingular : tp.nochePlural}`;
  }
  if (service.vertical === "ninos") {
    return `${tp.estanciaMin} ${count} ${count === 1 ? tp.horaSingular : tp.horaPlural}`;
  }
  return `${tp.estanciaMin} ${count} ${count === 1 ? tp.diaSingular : tp.diaPlural}`;
}

function normalizeDiasDisponiblesProveedor(dias) {
  const ALL_DAYS = ["lun", "mar", "mie", "jue", "vie", "sab", "dom"];
  if (!Array.isArray(dias) || dias.length === 0) return ALL_DAYS;
  return dias;
}

function hasPetFriendly(service) {
  const desc = getServiceDescription(service).toLowerCase();
  return /pet[-_\s]?friendly/i.test(desc);
}

function StarRating({ value, size = 12 }) {
  return (
    <div className="flex gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <svg
          key={star}
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill={star <= value ? GOLD : "none"}
          stroke={star <= value ? GOLD : "#ddd"}
          strokeWidth={1.5}
          aria-hidden
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M11.48 3.499a.562.562 0 0 1 1.04 0l2.125 5.111a.563.563 0 0 0 .475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 0 0-.182.557l1.285 5.385a.562.562 0 0 1-.84.61l-4.725-2.885a.562.562 0 0 0-.586 0L6.982 20.54a.562.562 0 0 1-.84-.61l1.285-5.386a.562.562 0 0 0-.182-.557l-4.204-3.602a.562.562 0 0 1 .321-.988l5.518-.442a.563.563 0 0 0 .475-.345L11.48 3.5Z"
          />
        </svg>
      ))}
    </div>
  );
}

function Tag({ children, light, color, title }) {
  return (
    <span
      className="rounded-full px-2 py-0.5 text-[9px] font-semibold"
      style={{ backgroundColor: light, color }}
      title={title}
    >
      {children}
    </span>
  );
}

function StatItem({ value, label }) {
  return (
    <div>
      <p className="text-[20px] leading-none" style={{ color: "#1d4f91", fontWeight: 200 }}>
        {value}
      </p>
      <p className="mt-1 text-[9px] font-medium uppercase tracking-wide" style={{ color: "#6b6b6b" }}>
        {label}
      </p>
    </div>
  );
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const lang = await resolveLang(params);
  const supabase = getPublicSupabase();

  const { data: perfil } = await supabase
    .from("profiles_public")
    .select("nombre, apellido, descripcion, ciudad, verificado")
    .eq("id", id)
    .maybeSingle();

  if (!perfil || perfil.verificado !== true) {
    return {
      title: "Perfil no disponible",
      description: "Este perfil no está disponible en Home&Heart.",
      robots: { index: false, follow: false },
    };
  }

  const { data: servicios } = await supabase
    .from("services")
    .select("vertical, precio")
    .eq("proveedor_id", id)
    .eq("disponible", true)
    .or("revision_estado.is.null,revision_estado.eq.aprobado")
    .limit(50);

  const verticales = servicios
    ?.map((s) =>
      s.vertical === "alojamiento"
        ? "Alojamiento"
        : s.vertical === "ninos"
          ? "Niñera"
          : "Mascotas",
    )
    .join(", ");

  const title = perfil
    ? `${perfil.nombre} ${perfil.apellido} · ${verticales || "Servicios"} en ${perfil.ciudad || "España"}`
    : "Proveedor verificado";

  const description =
    perfil?.descripcion?.slice(0, 150) ||
    `Proveedor verificado en ${perfil?.ciudad || "España"}`;

  return buildPageMetadata({
    lang,
    path: `/proveedor/${id}`,
    title: title.length > 47 ? `${title.slice(0, 46).trimEnd()}…` : title,
    description,
  });
}

export default async function ProveedorPage({ params }) {
  const { id } = await params;
  const supabase = getPublicSupabase();

  const lang = await resolveLang(params);
  const tp = (translations[lang] ?? translations.es).proveedor;

  // Localized VERTICAL_THEME (built inside component to use tp)
  const VERTICAL_THEME = {
    alojamiento: {
      label: tp.verticalAlojamiento,
      color: VERTICAL_COLORS.alojamiento.color,
      light: VERTICAL_COLORS.alojamiento.light,
      priceSuffix: tp.precioNoche,
    },
    ninos: {
      label: tp.verticalNinos,
      color: VERTICAL_COLORS.ninos.color,
      light: VERTICAL_COLORS.ninos.light,
      priceSuffix: tp.precioHora,
    },
    mascotas: {
      label: tp.verticalMascotas,
      color: VERTICAL_COLORS.mascotas.color,
      light: VERTICAL_COLORS.mascotas.light,
      priceSuffix: tp.precioDia,
    },
  };

  // Localized cancel policies
  const CANCEL_POLICIES = {
    flexible: { name: tp.cancelFlexible },
    moderada: { name: tp.cancelModerada },
    estricta: { name: tp.cancelEstricta },
  };

  function getCancelPolicy(policyKey) {
    const key = normalizeCancelPolicy(policyKey);
    return CANCEL_POLICIES[key];
  }

  function getServiceTags(service) {
    const tags = [];
    const cancelPolicy = getCancelPolicy(service.cancellation_policy);
    const estanciaMinLabel = formatEstanciaMinima(service, tp);

    if (shouldShowNruVerifiedBadge(service)) {
      tags.push({ text: tp.nruTag, light: "#e8f0fb", color: "#163a6b" });
    }

    if (
      service.vertical === "alojamiento" &&
      (service.disponible_para_viajar || hasPetFriendly(service))
    ) {
      tags.push({ text: tp.petFriendlyTag, light: "#e6f4f0", color: "#085041" });
    }

    if (service.reserva_inmediata) {
      tags.push({ text: tp.reservaInmediataTag, light: "#fdf3e3", color: "#92400e" });
    }

    if (cancelPolicy) {
      tags.push({ text: cancelPolicy.name, light: "#f7f5f2", color: "#6b6b6b" });
    }

    if (estanciaMinLabel) {
      tags.push({ text: estanciaMinLabel, light: "#f7f5f2", color: "#6b6b6b" });
    }

    return tags;
  }

  function getPrimaryVertical(services) {
    if (!services?.length) return VERTICAL_THEME.alojamiento;
    const vertical = services[0].vertical;
    return VERTICAL_THEME[vertical] ?? VERTICAL_THEME.alojamiento;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles_public")
    .select(PROFILES_PUBLIC_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (profileError || !profile || profile.verificado !== true) {
    notFound();
  }

  const suspendidoCancelaciones = profile.suspendido_cancelaciones === true;

  // Perfil público: sin dirección exacta, teléfono ni coordenadas precisas.
  // Si está suspendido por cancelaciones, no listar anuncios reservables.
  const [
    { data: servicesRaw },
    { data: reviews },
    { data: allRatings },
    { data: referenciasCompletadas },
  ] = await Promise.all([
    suspendidoCancelaciones
      ? Promise.resolve({ data: [] })
      : supabase
          .from("services")
          .select(
            `
      id,
      titulo,
      vertical,
      precio,
      disponible,
      cancellation_policy,
      reserva_inmediata,
      descripcion,
      descripcion_anuncio,
      foto_url,
      fotos,
      tipo_alojamiento,
      modalidad,
      location_zone,
      ciudad,
      proveedor_id,
      oferta_descuento,
      oferta_valida_hasta,
      oferta_titulo,
      oferta_descripcion,
      disponible_para_viajar,
      capacidad,
      capacidad_maxima,
      huespedes_incluidos,
      precio_huesped_extra,
      amenities,
      jardin,
      paseos_incluidos,
      fotos_actualizaciones,
      mascotas_detalle,
      ninos_detalle,
      normas,
      check_in,
      check_out,
      estancia_minima,
      estancia_maxima,
      antelacion_minima,
      dias_disponibles,
      proveedor_emergencia,
      anos_experiencia,
      revision_estado,
      tipo_proveedor,
      nru,
      nru_estado
    `,
          )
          .eq("proveedor_id", id)
          .eq("disponible", true)
          .or("revision_estado.is.null,revision_estado.eq.aprobado")
          .limit(50),
    supabase
      .from("reviews")
      .select("id, valoracion, comentario, created_at, cliente_id")
      .eq("proveedor_id", id)
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("reviews")
      .select("valoracion, cliente_id")
      .eq("proveedor_id", id)
      .limit(1000),
    supabase
      .from("referencias_public")
      .select(
        "nombre_referente, relacion, conoce_desde, recomendaria, comentario",
      )
      .eq("proveedor_id", id)
      .order("nombre_referente", { ascending: true })
      .limit(50),
  ]);

  const services = servicesRaw ?? [];
  const serviceIds = services.map((s) => s.id);

  const [bloqueosResult, reservasResult, clientesResult] = await Promise.all([
    serviceIds.length > 0
      ? supabase
          .from("disponibilidad")
          .select("fecha_inicio, fecha_fin, service_id")
          .in("service_id", serviceIds)
          .limit(500)
      : Promise.resolve({ data: [] }),
    serviceIds.length > 0
      ? supabase
          .from("bookings")
          .select("id", { count: "exact", head: true })
          .in("service_id", serviceIds)
      : Promise.resolve({ count: 0 }),
    reviews?.length
      ? supabase
          .from("profiles_public")
          .select("id, nombre")
          .in(
            "id",
            [...new Set(reviews.map((r) => r.cliente_id).filter(Boolean))],
          )
      : Promise.resolve({ data: [] }),
  ]);

  const bloqueosCalendario = bloqueosResult.data ?? [];
  const reservasCount = reservasResult.count ?? 0;

  const servicesParaCalendario = (services ?? []).map((service) => {
    const vertical = VERTICAL_THEME[service.vertical] ?? VERTICAL_THEME.alojamiento;
    return {
      id: service.id,
      titulo: service.titulo || vertical.label,
      label: vertical.label,
      dias_disponibles: normalizeDiasDisponiblesProveedor(service.dias_disponibles),
    };
  });

  const avalesCount = referenciasCompletadas?.length ?? 0;
  const ratingAgg = computeProveedorRating(allRatings);
  const reviewCount = ratingAgg.count;
  const averageRating = formatProveedorRatingAvg(ratingAgg);

  const namesMap = Object.fromEntries(
    (clientesResult.data ?? []).map((c) => [c.id, c.nombre]),
  );

  const reviewsWithNames = (reviews ?? []).map((review) => ({
    ...review,
    cliente_nombre: namesMap[review.cliente_id] || "Cliente",
  }));

  const fullName = formatProviderPublicName(profile);
  const zone = profile.location_zone || profile.ciudad || "España";
  const bio = profile.descripcion || "";
  const languages = Array.isArray(profile.idiomas) ? profile.idiomas : [];
  const avatarUrl = profile.foto_perfil || profile.foto_url || null;
  const initials = getInitials(profile.nombre, profile.apellido);
  const isVerified = profile.verificado === true;
  const primaryTheme = getPrimaryVertical(services);
  const hasNruVerificado = (services ?? []).some((s) =>
    shouldShowNruVerifiedBadge(s),
  );
  const respondeHoras = (services ?? []).length
    ? Math.min(...(services ?? []).map((s) => Number(s.antelacion_minima) || 24))
    : 24;
  const firstServiceId = services?.[0]?.id;
  const verificadoBadgeTooltip = getVerificadoBadgeTooltip(lang);

  const servicesParaTraduccion = (services ?? []).map((service) => {
    const vertical = VERTICAL_THEME[service.vertical] ?? VERTICAL_THEME.alojamiento;
    return {
      id: service.id,
      titulo: service.titulo || vertical.label,
      descripcion: getServiceDescription(service),
      oferta_descripcion: service.oferta_descripcion || "",
      oferta_titulo: service.oferta_titulo || "",
    };
  });

  return (
    <div className="min-h-screen font-sans" style={{ backgroundColor: "#f7f5f2", color: "#1a1a1a" }}>
      {/* Navbar */}
      <header
        className="border-b"
        style={{ backgroundColor: "#f7f5f2", borderColor: "#e8e4de" }}
      >
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4">
          <Link href="/" className="shrink-0 no-underline">
            <p className="text-[18px] leading-none text-[#111]" style={{ fontFamily: SERIF }}>
              Home<span className="italic" style={{ color: "#1d4f91" }}>&</span>
              Heart
            </p>
          </Link>
          <div className="flex items-center gap-4">
            <Link
              href="/buscar"
              className="text-[12px] no-underline transition-opacity hover:opacity-80"
              style={{ color: "#6b6b6b" }}
            >
              {tp.volver}
            </Link>
            <Link
              href="/dashboard"
              className="px-3.5 py-1.5 text-[12px] font-semibold text-white no-underline transition-opacity hover:opacity-90"
              style={{ backgroundColor: "#1d4f91", borderRadius: 4 }}
            >
              {tp.miCuenta}
            </Link>
          </div>
        </div>
      </header>

      <ProveedorTranslateProvider bio={bio} services={servicesParaTraduccion}>
        {/* Header proveedor */}
        <header
          className="relative border-b bg-white"
          style={{ borderColor: "#e8e4de", padding: 28 }}
        >
          <FavoritoButton proveedorId={id} className="absolute right-7 top-7 z-10" />

          <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-[72px_1fr_auto] lg:items-start">
            {/* Avatar */}
            <ProfileAvatar
              src={avatarUrl}
              nombre={profile.nombre}
              apellido={profile.apellido}
              initials={initials}
              alt={fullName}
              size={72}
              bgColor={primaryTheme.color}
              className="mx-auto lg:mx-0"
            />

            {/* Info */}
            <div className="min-w-0 text-center lg:text-left">
              <h1
                className="text-[#111]"
                style={{ fontFamily: SERIF, fontWeight: 300, fontSize: 22 }}
              >
                {fullName || tp.proveedorFallback}
              </h1>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-2 lg:justify-start">
                <ProveedorTipoBadge
                  tipo={resolveProveedorPublicTipo(services || [], profile)}
                />
              </div>
              <p className="mt-1 text-[12px] text-[#6b6b6b]">{zone}</p>

              <div className="mt-2 flex flex-wrap items-center justify-center gap-2 lg:justify-start">
                {isVerified && (
                  <Tag
                    light="#e8f0fb"
                    color="#163a6b"
                    title={verificadoBadgeTooltip}
                  >
                    {tp.verificado}
                  </Tag>
                )}
                {avalesCount > 0 && (
                  <Tag light="#e6f4f0" color="#085041">
                    {avalesCount} {avalesCount !== 1 ? tp.avales : tp.aval}
                  </Tag>
                )}
                {profile.badge_respuesta === "rapido" && (
                  <Tag light="#e6f4f0" color="#085041">
                    {tp.respondeRapido}
                  </Tag>
                )}
                {profile.badge_respuesta === "pocas_horas" && (
                  <Tag light="#fdf3e3" color="#92400e">
                    {tp.respondePocasHoras}
                  </Tag>
                )}
                {hasNruVerificado && (
                  <Tag light="#e8f0fb" color="#163a6b">
                    {tp.nruBadge}
                  </Tag>
                )}
              </div>

              <ProveedorTranslateButton />

              {languages.length > 0 && (
                <div className="mt-3 flex flex-wrap justify-center gap-1.5 lg:justify-start">
                  {languages.map((lang) => (
                    <span
                      key={lang}
                      className="rounded-full px-2.5 py-0.5 text-[10px] font-medium"
                      style={{ backgroundColor: "#f7f5f2", color: "#666" }}
                    >
                      {lang}
                    </span>
                  ))}
                </div>
              )}

              <div className="proveedor-header-bio">
                <ProveedorBioText bio={bio} />
              </div>
            </div>

            {/* Acciones */}
            <div className="flex flex-col items-center gap-2 lg:items-end">
              {firstServiceId && (
                <Link
                  href={`/reservar/${firstServiceId}`}
                  className="w-full min-w-[140px] rounded px-5 py-2.5 text-center text-[12px] font-semibold text-white no-underline transition-opacity hover:opacity-90 lg:w-auto"
                  style={{ backgroundColor: "#1d4f91", borderRadius: 4 }}
                >
                  {tp.reservar}
                </Link>
              )}
              <ProveedorPreguntarButton
                proveedorId={id}
                className="w-full min-w-[140px] rounded border px-5 py-2.5 text-[12px] font-semibold transition-colors hover:bg-[#e8f0fb] disabled:opacity-60 lg:w-auto"
                style={{ borderColor: "#1d4f91", color: "#1d4f91", borderRadius: 4 }}
              >
                {tp.preguntar}
              </ProveedorPreguntarButton>
              <NativeShareButton
                title={fullName || tp.proveedorFallback}
                text={tp.compartirTexto?.(fullName) || fullName}
                url={`/proveedor/${id}`}
                label={tp.compartir}
                className="w-full min-w-[140px] rounded border px-5 py-2.5 text-[12px] font-semibold transition-colors hover:bg-[#e8f0fb] lg:w-auto"
                style={{ borderColor: "#1d4f91", color: "#1d4f91", borderRadius: 4 }}
              />
              <div className="proveedor-reportar-wrap">
                <ReportarPerfilButton
                  proveedorId={id}
                  proveedorNombre={fullName || tp.proveedorFallback}
                />
              </div>
            </div>
          </div>

          {/* Stats */}
          <div
            className="mx-auto mt-5 flex max-w-6xl flex-wrap gap-6 border-t pt-4"
            style={{ borderColor: "#f0ede8" }}
          >
            <StatItem
              value={averageRating ?? "—"}
              label={tp.valoracionMedia}
            />
            <StatItem value={reservasCount} label={tp.numReservas} />
            <StatItem value={avalesCount} label={tp.numAvales} />
            <StatItem value={`${respondeHoras}h`} label={tp.respondeEn} />
          </div>
        </header>

        {/* Body 2 columnas */}
        <div className="mx-auto grid max-w-6xl lg:grid-cols-2">
          {/* Columna izquierda */}
          <div
            className="border-b lg:border-b-0 lg:border-r"
            style={{ borderColor: "#e8e4de", padding: "20px 24px" }}
          >
            {/* Servicios */}
            <section>
              <h2
                className="text-[13px] font-semibold uppercase tracking-wide text-[#6b6b6b]"
                style={{ fontFamily: SERIF }}
              >
                {tp.serviciosDisponibles}
              </h2>

              {(!services || services.length === 0) && (
                <p className="mt-3 text-[12px] text-[#6b6b6b]">
                  {tp.sinServicios}
                </p>
              )}

              <ul className="mt-4 flex flex-col gap-3">
                {(services ?? []).map((service) => {
                  const vertical =
                    VERTICAL_THEME[service.vertical] ?? VERTICAL_THEME.alojamiento;
                  const ofertaActiva = isOfertaActiva(service);
                  const precioConDescuento = ofertaActiva
                    ? getPrecioConDescuento(service.precio, service.oferta_descuento)
                    : null;
                  const displayPrice = ofertaActiva
                    ? formatPrice(precioConDescuento, vertical.priceSuffix, tp)
                    : formatPrice(service.precio, vertical.priceSuffix, tp);
                  const tags = getServiceTags(service);

                  return (
                    <li
                      key={service.id}
                      className="rounded-lg border bg-white p-4"
                      style={{ borderColor: "#e8e4de" }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: vertical.color }}
                            aria-hidden
                          />
                          <div className="proveedor-servicio-titulo min-w-0 truncate">
                            <ServicioTituloText
                              serviceId={service.id}
                              titulo={service.titulo || vertical.label}
                            />
                          </div>
                        </div>
                        <p
                          className="shrink-0 text-[15px] font-semibold"
                          style={{ color: "#1d4f91" }}
                        >
                          {displayPrice}
                        </p>
                      </div>

                      {tags.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {tags.map((tag) => (
                            <Tag key={tag.text} light={tag.light} color={tag.color}>
                              {tag.text}
                            </Tag>
                          ))}
                        </div>
                      )}

                      <ServiceAnuncioContentTranslated service={service} />
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Reseñas */}
            <section className="mt-8">
              <h2
                className="text-[13px] font-semibold uppercase tracking-wide text-[#6b6b6b]"
                style={{ fontFamily: SERIF }}
              >
                {tp.resenas}
              </h2>

              {reviewCount === 0 ? (
                <p className="mt-3 text-[12px] text-[#6b6b6b]">{tp.sinValoraciones}</p>
              ) : (
                <>
                  <div
                    className="mt-4 rounded-lg border bg-white p-4"
                    style={{ borderColor: "#e8e4de" }}
                  >
                    <div className="flex items-center gap-3">
                      <p
                        className="text-[32px] leading-none"
                        style={{ color: "#1d4f91", fontWeight: 200 }}
                      >
                        {averageRating}
                      </p>
                      <div>
                        <StarRating
                          value={Math.round(Number(averageRating))}
                          size={14}
                        />
                        <p className="mt-1 text-[10px] text-[#6b6b6b]">
                          {tp.numResenas(reviewCount)}
                        </p>
                      </div>
                    </div>
                  </div>

                  <ul className="mt-3 flex flex-col gap-3">
                    {reviewsWithNames.map((review) => (
                      <li
                        key={review.id}
                        className="rounded-lg border bg-white p-4"
                        style={{ borderColor: "#e8e4de" }}
                      >
                        <StarRating value={review.valoracion} size={10} />
                        {review.comentario && (
                          <p className="mt-2 text-[11px] italic leading-relaxed text-[#666]">
                            {review.comentario}
                          </p>
                        )}
                        <p className="mt-2 text-[9px] text-[#6b6b6b]">
                          — {review.cliente_nombre}
                        </p>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>

            {/* Avales */}
            {avalesCount > 0 && (
              <section className="mt-8">
                <h2
                  className="text-[13px] font-semibold uppercase tracking-wide text-[#6b6b6b]"
                  style={{ fontFamily: SERIF }}
                >
                  {tp.avalesExternos}
                </h2>
                <ul className="mt-4 flex flex-col gap-3">
                  {referenciasCompletadas.map((ref, index) => (
                    <li
                      key={`${ref.nombre_referente}-${index}`}
                      className="rounded-lg border bg-white p-4"
                      style={{ borderColor: "#e8e4de" }}
                    >
                      <div className="flex items-start gap-3">
                        <span
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
                          style={{ backgroundColor: "#e8f0fb", color: "#1d4f91" }}
                        >
                          {getReferenteInitial(ref.nombre_referente)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[12px] font-semibold text-[#1a1a1a]">
                            {ref.nombre_referente}
                          </p>
                          <p className="text-[10px] text-[#6b6b6b]">{ref.relacion}</p>
                          {ref.comentario && (
                            <p className="mt-2 text-[11px] italic leading-relaxed text-[#666]">
                              {ref.comentario}
                            </p>
                          )}
                          {ref.recomendaria === true && (
                            <p className="mt-2 text-[10px] font-semibold text-[#0e7a5c]">
                              {tp.recomendaria}
                            </p>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          {/* Columna derecha — Disponibilidad */}
          <div style={{ padding: "20px 24px" }}>
            <div className="proveedor-calendario-panel">
              <CalendarioDisponibilidad
                services={servicesParaCalendario}
                bloqueos={bloqueosCalendario}
              />
            </div>
          </div>
        </div>
      </ProveedorTranslateProvider>

      <style
        dangerouslySetInnerHTML={{
          __html: `
            .proveedor-calendario-panel > section {
              margin: 0 !important;
              border: none !important;
              padding: 0 !important;
              background: transparent !important;
              border-radius: 0 !important;
            }
            .proveedor-calendario-panel h2 {
              font-size: 13px !important;
              font-weight: 600 !important;
              text-transform: uppercase !important;
              letter-spacing: 0.05em !important;
              color: #888 !important;
              font-family: Georgia, serif !important;
            }
            .proveedor-calendario-panel > section > p {
              display: none;
            }
            .proveedor-calendario-panel .lg\\:block {
              display: none !important;
            }
            .proveedor-calendario-panel .lg\\:flex-row > div:last-child {
              display: none !important;
            }
            .proveedor-calendario-panel button[aria-label="Mes anterior"],
            .proveedor-calendario-panel button[aria-label="Mes siguiente"] {
              border-radius: 4px !important;
              border-color: #e8e4de !important;
              height: 32px !important;
              width: 32px !important;
            }
            .proveedor-calendario-panel .grid.grid-cols-7.gap-1.text-center {
              color: #bbb !important;
              font-size: 9px !important;
            }
            .proveedor-calendario-panel a[href*="/reservar/"] {
              border-radius: 4px !important;
              font-size: 12px !important;
            }
            .proveedor-header-bio p {
              margin-top: 12px !important;
              padding-top: 0 !important;
              border-top: none !important;
              font-size: 12px !important;
              line-height: 1.7 !important;
              color: #888 !important;
            }
            .proveedor-servicio-titulo p {
              margin: 0 !important;
              font-size: 13px !important;
              font-weight: 600 !important;
            }
            .proveedor-servicio-desc p {
              margin-top: 4px !important;
              font-size: 11px !important;
              color: #aaa !important;
              line-height: 1.4 !important;
            }
            .proveedor-reportar-wrap > p {
              margin-top: 4px !important;
              text-align: right !important;
              font-size: 14px !important;
              color: #4a4a4a !important;
            }
            .proveedor-reportar-wrap > p > button.reportar-perfil-trigger {
              color: #1d4f91 !important;
              font-size: 14px !important;
              text-decoration: underline !important;
            }
          `,
        }}
      />
    </div>
  );
}
