-- Registro en servidor de la elección de cookies (historial). Sin IP ni user-agent.

CREATE TABLE IF NOT EXISTS public.cookie_consent_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_id uuid NOT NULL,
  user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  version text NOT NULL,
  tecnicas boolean NOT NULL DEFAULT true,
  analitica boolean NOT NULL,
  publicidad boolean NOT NULL,
  decided_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.cookie_consent_log IS
  'Historial de decisiones de cookies (banner). Sin IP ni user-agent. Solo service_role.';

CREATE INDEX IF NOT EXISTS cookie_consent_log_visitor_id_idx
  ON public.cookie_consent_log (visitor_id);

CREATE INDEX IF NOT EXISTS cookie_consent_log_user_id_idx
  ON public.cookie_consent_log (user_id)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS cookie_consent_log_decided_at_idx
  ON public.cookie_consent_log (decided_at);

ALTER TABLE public.cookie_consent_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.cookie_consent_log FROM PUBLIC;
REVOKE ALL ON TABLE public.cookie_consent_log FROM anon, authenticated;
GRANT ALL ON TABLE public.cookie_consent_log TO service_role;
