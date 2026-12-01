-- Tasas de comisión persistidas por reserva (cliente / proveedor).
-- Refleja SQL ya aplicado en Supabase (IF NOT EXISTS).

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS tasa_comision_cliente numeric(5,4);

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS tasa_comision_proveedor numeric(5,4);

COMMENT ON COLUMN public.bookings.tasa_comision_cliente IS
  'Tasa de comisión de cliente aplicada a esta reserva (0–1). Null solo en filas previas al backfill.';

COMMENT ON COLUMN public.bookings.tasa_comision_proveedor IS
  'Tasa de comisión de proveedor aplicada a esta reserva (0–1). Null solo en filas previas al backfill.';

-- Backfill de reservas existentes (idempotente: solo rellena nulls).
UPDATE public.bookings
SET tasa_comision_cliente = 0.14
WHERE tasa_comision_cliente IS NULL;

UPDATE public.bookings
SET tasa_comision_proveedor = 0.04
WHERE tasa_comision_proveedor IS NULL;
