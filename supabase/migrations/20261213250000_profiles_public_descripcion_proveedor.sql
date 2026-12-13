-- profiles_public: la bio (descripcion) de clientes deja de ser pública.
-- Solo cambia la columna descripcion; el resto de la vista se mantiene
-- igual que en 20261213210000_suspension_cancelaciones_proveedor.sql.

CREATE OR REPLACE VIEW public.profiles_public AS
SELECT
  id,
  nombre,
  apellido,
  foto_perfil,
  foto_url,
  ciudad,
  location_zone,
  CASE
    WHEN role = 'proveedor' THEN descripcion
    ELSE NULL
  END AS descripcion,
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

COMMENT ON VIEW public.profiles_public IS
  'Perfil público. descripcion solo se expone si role = proveedor (clientes → NULL).';
