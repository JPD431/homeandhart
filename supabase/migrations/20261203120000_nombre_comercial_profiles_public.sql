ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS nombre_comercial text;

COMMENT ON COLUMN public.profiles.nombre_comercial IS
  'Nombre comercial o razón social opcional del proveedor profesional. Visible en anuncio/perfil; NIF/CIF no se expone.';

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
  (doc_dni_url IS NOT NULL AND doc_antecedentes_url IS NOT NULL) AS documentos_completos,
  cobros_activos,
  (dni_estado = 'verificado'::text) AS dni_verificado,
  tipo_proveedor,
  nombre_comercial
FROM public.profiles;

GRANT SELECT ON public.profiles_public TO anon, authenticated;
