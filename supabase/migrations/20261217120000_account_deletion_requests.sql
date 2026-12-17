-- Solicitudes de cierre de cuenta cuando el borrado está bloqueado
-- (reservas activas, pagos, reembolsos, incidencias, etc.).
-- Solo service role (RLS sin políticas para anon/authenticated).

CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NULL REFERENCES auth.users (id) ON DELETE SET NULL,
  block_reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz NULL,
  resolved_at timestamptz NULL,
  estado text NOT NULL DEFAULT 'abierta'
    CHECK (estado IN ('abierta', 'lista_para_revisar', 'resuelta'))
);

COMMENT ON TABLE public.account_deletion_requests IS
  'Solicitudes de cierre de cuenta registradas cuando el borrado inmediato está bloqueado. Mínimos datos; sin email ni nombre.';

COMMENT ON COLUMN public.account_deletion_requests.block_reason IS
  'Motivo del bloqueo (active_bookings, deuda_pendiente, incidencia_abierta, …).';

COMMENT ON COLUMN public.account_deletion_requests.estado IS
  'abierta = pendiente; lista_para_revisar = ya no hay bloqueo (revisión humana); resuelta = tramitada.';

CREATE INDEX IF NOT EXISTS account_deletion_requests_user_open_idx
  ON public.account_deletion_requests (user_id)
  WHERE estado IN ('abierta', 'lista_para_revisar');

CREATE INDEX IF NOT EXISTS account_deletion_requests_estado_idx
  ON public.account_deletion_requests (estado, created_at);

ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;

-- Sin políticas para anon/authenticated → solo service_role (bypass RLS).
