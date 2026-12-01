-- Casillas de registro ampliadas + IP de aceptación en user_consents.
-- Idempotente: se puede ejecutar más de una vez en el SQL Editor.

-- 1) IP capturada en servidor (x-forwarded-for), nunca enviada por el cliente.
ALTER TABLE public.user_consents
  ADD COLUMN IF NOT EXISTS ip_address text;

COMMENT ON COLUMN public.user_consents.ip_address IS
  'IP del cliente en el momento de la aceptación (primer hop de x-forwarded-for)';

-- 2) Ampliar document_type (drop + add para poder re-ejecutar)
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
      'autorizacion_publicidad'
    )
  );

-- 3) Trigger de alta: lee consentimientos + IP del metadata (inyectada por /api/auth/register)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
DECLARE
  v_acepta_mayor_edad boolean;
  v_acepta_terminos boolean;
  v_acepta_cancelaciones boolean;
  v_acepta_privacidad boolean;
  v_acepta_intermediacion boolean;
  v_acepta_marketing boolean;
  v_acepta_publicidad boolean;
  v_terminos_version text;
  v_privacidad_version text;
  v_cancelaciones_version text;
  v_legal_version text;
  v_consent_ip text;
  v_now timestamptz := now();
BEGIN
  v_acepta_mayor_edad := COALESCE(
    (NEW.raw_user_meta_data->>'acepto_mayor_edad')::boolean,
    false
  );
  v_acepta_terminos := COALESCE(
    (NEW.raw_user_meta_data->>'acepto_terminos')::boolean,
    false
  );
  v_acepta_cancelaciones := COALESCE(
    (NEW.raw_user_meta_data->>'acepto_cancelaciones')::boolean,
    v_acepta_terminos
  );
  v_acepta_privacidad := COALESCE(
    (NEW.raw_user_meta_data->>'acepto_privacidad')::boolean,
    false
  );
  v_acepta_intermediacion := COALESCE(
    (NEW.raw_user_meta_data->>'acepto_intermediacion')::boolean,
    false
  );
  v_acepta_marketing := COALESCE(
    (NEW.raw_user_meta_data->>'acepto_marketing_email')::boolean,
    false
  );
  v_acepta_publicidad := COALESCE(
    (NEW.raw_user_meta_data->>'acepto_autorizacion_publicidad')::boolean,
    false
  );

  v_terminos_version := NULLIF(trim(NEW.raw_user_meta_data->>'terminos_version'), '');
  v_privacidad_version := NULLIF(trim(NEW.raw_user_meta_data->>'privacidad_version'), '');
  v_cancelaciones_version := NULLIF(trim(NEW.raw_user_meta_data->>'cancelaciones_version'), '');
  v_legal_version := NULLIF(trim(NEW.raw_user_meta_data->>'legal_docs_version'), '');
  v_consent_ip := NULLIF(trim(NEW.raw_user_meta_data->>'consent_ip'), '');

  IF v_cancelaciones_version IS NULL THEN
    v_cancelaciones_version := COALESCE(v_legal_version, v_terminos_version);
  END IF;

  INSERT INTO public.profiles (
    id,
    nombre,
    apellido,
    role,
    codigo_referido,
    reservas_sin_comision,
    reservas_sin_comision_cliente,
    reservas_sin_comision_proveedor,
    acepto_terminos_at,
    terminos_version,
    acepto_privacidad_at,
    privacidad_version
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'nombre', split_part(NEW.email, '@', 1)),
    COALESCE(NEW.raw_user_meta_data->>'apellido', ''),
    COALESCE(NEW.raw_user_meta_data->>'role', 'cliente'),
    'HH-' || upper(substring(COALESCE(NEW.raw_user_meta_data->>'nombre', split_part(NEW.email, '@', 1)) from 1 for 4)) || floor(random() * 9000 + 1000)::text,
    3,
    3,
    3,
    CASE WHEN v_acepta_terminos AND v_terminos_version IS NOT NULL THEN v_now ELSE NULL END,
    CASE WHEN v_acepta_terminos AND v_terminos_version IS NOT NULL THEN v_terminos_version ELSE NULL END,
    CASE WHEN v_acepta_privacidad AND v_privacidad_version IS NOT NULL THEN v_now ELSE NULL END,
    CASE WHEN v_acepta_privacidad AND v_privacidad_version IS NOT NULL THEN v_privacidad_version ELSE NULL END
  )
  ON CONFLICT (id) DO NOTHING;

  IF v_acepta_mayor_edad AND COALESCE(v_legal_version, v_terminos_version) IS NOT NULL THEN
    INSERT INTO public.user_consents (user_id, document_type, document_version, accepted_at, source, ip_address)
    VALUES (NEW.id, 'mayor_edad', COALESCE(v_legal_version, v_terminos_version), v_now, 'registro', v_consent_ip);
  END IF;

  IF v_acepta_terminos AND v_terminos_version IS NOT NULL THEN
    INSERT INTO public.user_consents (user_id, document_type, document_version, accepted_at, source, ip_address)
    VALUES (NEW.id, 'terminos', v_terminos_version, v_now, 'registro', v_consent_ip);
  END IF;

  IF v_acepta_cancelaciones AND v_cancelaciones_version IS NOT NULL THEN
    INSERT INTO public.user_consents (user_id, document_type, document_version, accepted_at, source, ip_address)
    VALUES (NEW.id, 'cancelaciones', v_cancelaciones_version, v_now, 'registro', v_consent_ip);
  END IF;

  IF v_acepta_privacidad AND v_privacidad_version IS NOT NULL THEN
    INSERT INTO public.user_consents (user_id, document_type, document_version, accepted_at, source, ip_address)
    VALUES (NEW.id, 'privacidad', v_privacidad_version, v_now, 'registro', v_consent_ip);
  END IF;

  IF v_acepta_intermediacion AND COALESCE(v_legal_version, v_terminos_version) IS NOT NULL THEN
    INSERT INTO public.user_consents (user_id, document_type, document_version, accepted_at, source, ip_address)
    VALUES (NEW.id, 'intermediacion', COALESCE(v_legal_version, v_terminos_version), v_now, 'registro', v_consent_ip);
  END IF;

  IF v_acepta_marketing AND COALESCE(v_legal_version, v_terminos_version) IS NOT NULL THEN
    INSERT INTO public.user_consents (user_id, document_type, document_version, accepted_at, source, ip_address)
    VALUES (NEW.id, 'marketing_email', COALESCE(v_legal_version, v_terminos_version), v_now, 'registro', v_consent_ip);
  END IF;

  IF v_acepta_publicidad AND COALESCE(v_legal_version, v_terminos_version) IS NOT NULL THEN
    INSERT INTO public.user_consents (user_id, document_type, document_version, accepted_at, source, ip_address)
    VALUES (NEW.id, 'autorizacion_publicidad', COALESCE(v_legal_version, v_terminos_version), v_now, 'registro', v_consent_ip);
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();
