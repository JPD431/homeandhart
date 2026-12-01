-- Checkout: nuevos document_type + booking_id en user_consents.
-- Refleja SQL ya aplicado en Supabase (IF NOT EXISTS / drop+add CHECK).

-- 1) Ampliar document_type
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
      'desistimiento_inicio_anticipado'
    )
  );

-- 2) Vincular aceptación a reserva (nullable; ON DELETE SET NULL)
ALTER TABLE public.user_consents
  ADD COLUMN IF NOT EXISTS booking_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'user_consents_booking_id_fkey'
  ) THEN
    ALTER TABLE public.user_consents
      ADD CONSTRAINT user_consents_booking_id_fkey
      FOREIGN KEY (booking_id)
      REFERENCES public.bookings(id)
      ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS user_consents_booking_id_idx
  ON public.user_consents (booking_id)
  WHERE booking_id IS NOT NULL;

COMMENT ON COLUMN public.user_consents.booking_id IS
  'Reserva asociada a la aceptación de checkout (nullable).';
