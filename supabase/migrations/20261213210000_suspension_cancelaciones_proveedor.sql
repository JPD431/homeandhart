-- Suspensión temporal (7 días) por 3.ª cancelación de proveedor en 12 meses.
-- Solo escribe el servidor con service role; no GRANT a authenticated sobre la columna
-- vía políticas nuevas (profiles ya está bajo RLS; clients leen su propia fila).

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS suspension_cancelaciones_hasta timestamptz;

COMMENT ON COLUMN public.profiles.suspension_cancelaciones_hasta IS
  'Si es futura, los anuncios del proveedor no aparecen en búsqueda ni se pueden reservar (cancelaciones repetidas). Expira sola.';

-- Exponer en profiles_public para filtrar búsqueda/reserva sin tocar services.disponible.
CREATE OR REPLACE VIEW public.profiles_public AS
SELECT
  id,
  nombre,
  apellido,
  foto_perfil,
  foto_url,
  ciudad,
  location_zone,
  descripcion,
  idiomas,
  verificado,
  badge_respuesta,
  tiempo_respuesta_horas,
  role,
  anos_experiencia,
  fecha_registro,
  (doc_dni_url IS NOT NULL) AS documentos_completos,
  cobros_activos,
  (dni_estado = 'verificado'::text) AS dni_verificado,
  tipo_proveedor,
  nombre_comercial,
  suspension_cancelaciones_hasta
FROM public.profiles;

GRANT SELECT ON public.profiles_public TO anon, authenticated;
