-- Añade document_type 'dni_consentimiento' a user_consents
-- (casilla TEXTO_CONSENTIMIENTO_DNI al subir DNI/NIE/pasaporte).

ALTER TABLE public.user_consents
  DROP CONSTRAINT IF EXISTS user_consents_document_type_check;

ALTER TABLE public.user_consents
  ADD CONSTRAINT user_consents_document_type_check
  CHECK (
    document_type IN (
      'terminos',
      'privacidad',
      'mayor_edad',
      'cancelaciones',
      'intermediacion',
      'marketing_email',
      'autorizacion_publicidad',
      'veracidad_normativa',
      'stripe_connect',
      'responsabilidad_fiscal',
      'revision_precio_pago',
      'intermediacion_inmediata',
      'desistimiento_inicio_anticipado',
      'declaracion_incidencia',
      'declaracion_reporte',
      'declaracion_resena',
      'derecho_alojamiento',
      'requisitos_legales_ninos',
      'requisitos_legales_mascotas',
      'dni_consentimiento'
    )
  );

COMMENT ON CONSTRAINT user_consents_document_type_check ON public.user_consents IS
  'Tipos de aceptación legal; incluye dni_consentimiento (subida de identidad).';
