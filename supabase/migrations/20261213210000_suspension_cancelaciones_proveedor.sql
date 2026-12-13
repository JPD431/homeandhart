-- Suspensión temporal (7 días) por 3.ª cancelación de proveedor en 12 meses.
-- La fecha vive solo en profiles (RLS / service role).
-- profiles_public expone únicamente un booleano calculado (sin fecha de sanción).

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS suspension_cancelaciones_hasta timestamptz;

COMMENT ON COLUMN public.profiles.suspension_cancelaciones_hasta IS
  'Si es futura, los anuncios del proveedor no aparecen en búsqueda ni se pueden reservar (cancelaciones repetidas). Expira sola. No se expone en profiles_public.';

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
  (
    suspension_cancelaciones_hasta IS NOT NULL
    AND suspension_cancelaciones_hasta > now()
  ) AS suspendido_cancelaciones
FROM public.profiles;

GRANT SELECT ON public.profiles_public TO anon, authenticated;
