-- Declaraciones legales por vertical (alojamiento / niños / mascotas).
-- Amplía user_consents.document_type manteniendo los 16 tipos previos.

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
      'requisitos_legales_mascotas'
    )
  );
