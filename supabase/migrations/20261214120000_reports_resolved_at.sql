-- Fecha de cierre de reports (resuelto / desestimado) para retención.
-- Si la columna ya existiera, el ADD es no-op.

ALTER TABLE public.reports
  ADD COLUMN IF NOT EXISTS resolved_at timestamptz;

COMMENT ON COLUMN public.reports.resolved_at IS
  'Momento en que el report pasó a resuelto o desestimado. Usado por retención (scrub) en lugar de created_at cuando existe.';

CREATE INDEX IF NOT EXISTS reports_resolved_at_idx
  ON public.reports (estado, resolved_at)
  WHERE estado IN ('resuelto', 'desestimado');
