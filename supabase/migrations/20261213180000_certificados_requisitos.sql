-- Requisitos documentales: mascotas solo DNI; niñeras DNI + delitos sexuales con fecha de emisión.
-- No revoca flags ninos_documentacion_aprobada / mascotas_documentacion_aprobada.
-- No borra archivos de Storage; solo anula la columna doc_antecedentes_url en profiles.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS doc_antecedentes_sexuales_emitido_at date;

COMMENT ON COLUMN public.profiles.doc_antecedentes_sexuales_emitido_at IS
  'Fecha de emisión del certificado de delitos de naturaleza sexual (caduca a 1 año).';

-- Misma concesión por columna que el resto de docs de perfil escritos desde el cliente.
GRANT INSERT (doc_antecedentes_sexuales_emitido_at),
  UPDATE (doc_antecedentes_sexuales_emitido_at)
ON public.profiles TO authenticated;

UPDATE public.profiles
SET doc_antecedentes_url = NULL
WHERE doc_antecedentes_url IS NOT NULL;

-- Si la función de borrado de cuenta anula docs a mano, incluir la nueva columna
-- en el próximo ajuste de delete_account; el SELECT de app ya la contempla.

-- profiles_public: solo cambia documentos_completos (DNI basta).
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
  nombre_comercial
FROM public.profiles;

GRANT SELECT ON public.profiles_public TO anon, authenticated;
