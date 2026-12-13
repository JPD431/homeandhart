-- Estado de reembolso Stripe tras cancelación (cliente / proveedor).
-- Solo escribe el servidor con service role; no GRANT a authenticated.

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS reembolso_estado text,
  ADD COLUMN IF NOT EXISTS reembolso_intentos integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reembolso_ultimo_error text,
  ADD COLUMN IF NOT EXISTS reembolso_pendiente_desde timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'bookings_reembolso_estado_check'
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_reembolso_estado_check
      CHECK (
        reembolso_estado IS NULL
        OR reembolso_estado IN ('pendiente', 'completado', 'fallido')
      );
  END IF;
END $$;

COMMENT ON COLUMN public.bookings.reembolso_estado IS
  'Estado del reembolso Stripe: null | pendiente | completado | fallido.';
COMMENT ON COLUMN public.bookings.reembolso_intentos IS
  'Intentos de reembolso Stripe (máx. 5 antes de fallido).';
COMMENT ON COLUMN public.bookings.reembolso_ultimo_error IS
  'Último error Stripe al reembolsar.';
COMMENT ON COLUMN public.bookings.reembolso_pendiente_desde IS
  'Primera vez que el reembolso quedó pendiente (SLA 14 días naturales).';

CREATE INDEX IF NOT EXISTS bookings_reembolso_pendiente_idx
  ON public.bookings (reembolso_estado, reembolso_pendiente_desde)
  WHERE reembolso_estado = 'pendiente';
