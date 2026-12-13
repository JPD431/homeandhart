-- Avisos de caducidad del certificado de delitos sexuales (emisión + 1 año).
-- Solo los escribe el servidor (service role / trigger); no GRANT a authenticated.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS cert_sexuales_aviso30_at timestamptz,
  ADD COLUMN IF NOT EXISTS cert_sexuales_aviso7_at timestamptz;

COMMENT ON COLUMN public.profiles.cert_sexuales_aviso30_at IS
  'Timestamp del último email de aviso a 30 días (caducidad certificado sexuales). Null al subir certificado nuevo.';

COMMENT ON COLUMN public.profiles.cert_sexuales_aviso7_at IS
  'Timestamp del último email de aviso a 7 días (caducidad certificado sexuales). Null al subir certificado nuevo.';

-- Al cambiar URL o fecha de emisión, reinicia avisos (el cliente no tiene GRANT sobre estas columnas).
CREATE OR REPLACE FUNCTION public.reset_cert_sexuales_avisos()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.doc_antecedentes_sexuales_emitido_at IS DISTINCT FROM OLD.doc_antecedentes_sexuales_emitido_at
     OR NEW.doc_antecedentes_sexuales_url IS DISTINCT FROM OLD.doc_antecedentes_sexuales_url THEN
    NEW.cert_sexuales_aviso30_at := NULL;
    NEW.cert_sexuales_aviso7_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reset_cert_sexuales_avisos ON public.profiles;

CREATE TRIGGER trg_reset_cert_sexuales_avisos
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.reset_cert_sexuales_avisos();
