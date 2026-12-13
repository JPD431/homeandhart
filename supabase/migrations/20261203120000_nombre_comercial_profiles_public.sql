-- Nombre comercial opcional (profesional) y exposición pública segura
-- de tipo_proveedor + nombre_comercial (sin NIF/CIF).

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS nombre_comercial text;

COMMENT ON COLUMN public.profiles.nombre_comercial IS
  'Nombre comercial o razón social opcional del proveedor profesional. Visible en anuncio/perfil; NIF/CIF no se expone.';

-- Recrear vista pública (añade tipo_proveedor y nombre_comercial).
-- Antes de aplicar en prod, verifica la definición actual con:
--   SELECT pg_get_viewdef('public.profiles_public'::regclass, true);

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
  documentos_completos,
  cobros_activos,
  (dni_estado = 'verificado') AS dni_verificado,
  tipo_proveedor,
  nombre_comercial
FROM public.profiles;

GRANT SELECT ON public.profiles_public TO anon, authenticated;
