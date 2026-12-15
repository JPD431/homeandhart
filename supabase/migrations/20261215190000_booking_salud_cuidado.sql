-- Datos de salud/cuidado opcionales para reservas de niñera (vertical ninos).
-- Tabla aparte: no se escriben en bookings. Solo service role inserta/actualiza/borra.
-- SELECT: cliente de la reserva o proveedor del servicio, y solo si la reserva
-- está confirmada, en_curso o completada. Sin acceso anon.

CREATE TABLE IF NOT EXISTS public.booking_salud_cuidado (
  booking_id uuid PRIMARY KEY REFERENCES public.bookings (id) ON DELETE CASCADE,
  alergias text NULL,
  medicacion text NULL,
  situacion_urgencia text NULL,
  alimentacion text NULL,
  necesidades_especiales text NULL,
  contacto_emergencia_nombre text NULL,
  contacto_emergencia_telefono text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT booking_salud_cuidado_alergias_len
    CHECK (alergias IS NULL OR char_length(alergias) <= 1000),
  CONSTRAINT booking_salud_cuidado_medicacion_len
    CHECK (medicacion IS NULL OR char_length(medicacion) <= 1000),
  CONSTRAINT booking_salud_cuidado_situacion_urgencia_len
    CHECK (situacion_urgencia IS NULL OR char_length(situacion_urgencia) <= 1000),
  CONSTRAINT booking_salud_cuidado_alimentacion_len
    CHECK (alimentacion IS NULL OR char_length(alimentacion) <= 1000),
  CONSTRAINT booking_salud_cuidado_necesidades_especiales_len
    CHECK (necesidades_especiales IS NULL OR char_length(necesidades_especiales) <= 1000),
  CONSTRAINT booking_salud_cuidado_contacto_nombre_len
    CHECK (
      contacto_emergencia_nombre IS NULL
      OR char_length(contacto_emergencia_nombre) <= 200
    ),
  CONSTRAINT booking_salud_cuidado_contacto_telefono_len
    CHECK (
      contacto_emergencia_telefono IS NULL
      OR char_length(contacto_emergencia_telefono) <= 40
    )
);

CREATE INDEX IF NOT EXISTS booking_salud_cuidado_created_at_idx
  ON public.booking_salud_cuidado (created_at);

COMMENT ON TABLE public.booking_salud_cuidado IS
  'Datos opcionales de salud/cuidado para reservas de niñera. Escritura solo service role.';

ALTER TABLE public.booking_salud_cuidado ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.booking_salud_cuidado FROM anon, authenticated;
GRANT SELECT ON TABLE public.booking_salud_cuidado TO authenticated;
GRANT ALL ON TABLE public.booking_salud_cuidado TO service_role;

-- Sin políticas INSERT/UPDATE/DELETE para authenticated (solo service role).

DROP POLICY IF EXISTS booking_salud_cuidado_select_participantes
  ON public.booking_salud_cuidado;

CREATE POLICY booking_salud_cuidado_select_participantes
  ON public.booking_salud_cuidado
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.bookings b
      LEFT JOIN public.services s ON s.id = b.service_id
      WHERE b.id = booking_salud_cuidado.booking_id
        AND b.estado IN ('confirmada', 'en_curso', 'completada')
        AND (
          b.cliente_id = auth.uid()
          OR s.proveedor_id = auth.uid()
        )
    )
  );

-- Tipos de consentimiento para casillas de salud (solo si se facilitan datos).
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
      'dni_consentimiento',
      'salud_consentimiento',
      'salud_legitimacion'
    )
  );

COMMENT ON CONSTRAINT user_consents_document_type_check ON public.user_consents IS
  'Tipos de aceptación legal; incluye salud_consentimiento y salud_legitimacion (cuidado niños).';
