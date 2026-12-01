-- Registro proveedor: tipo/NIF en profiles + casillas extra en user_consents.
-- Idempotente. NO ejecutar en producción sin revisión manual.
-- Parte de handle_new_user en 20261201160000_registration_consents_ip.sql
-- (sin reservas_sin_comision).

-- 1) Perfil: tipo de proveedor y NIF/CIF (solo relevantes si role = proveedor)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS tipo_proveedor text;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS nif_cif text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'profiles_tipo_proveedor_check'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_tipo_proveedor_check
      CHECK (
        tipo_proveedor IS NULL
        OR tipo_proveedor IN ('particular', 'profesional')
      );
  END IF;
END $$;

COMMENT ON COLUMN public.profiles.tipo_proveedor IS
  'particular | profesional (autónomo/empresa); solo proveedores';
COMMENT ON COLUMN public.profiles.nif_cif IS
  'NIF/CIF del proveedor profesional; null si particular o cliente';

-- 2) Ampliar document_type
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
      'responsabilidad_fiscal'
    )
  );

-- 3) Trigger: misma base que 20261201160000 + campos/casillas de proveedor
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
  v_acepta_veracidad boolean;
  v_acepta_stripe boolean;
  v_acepta_fiscal boolean;
  v_terminos_version text;
  v_privacidad_version text;
  v_cancelaciones_version text;
  v_legal_version text;
  v_consent_ip text;
  v_tipo_proveedor text;
  v_nif_cif text;
  v_role text;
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
  v_acepta_veracidad := COALESCE(
    (NEW.raw_user_meta_data->>'acepto_veracidad_normativa')::boolean,
    false
  );
  v_acepta_stripe := COALESCE(
    (NEW.raw_user_meta_data->>'acepto_stripe_connect')::boolean,
    false
  );
  v_acepta_fiscal := COALESCE(
    (NEW.raw_user_meta_data->>'acepto_responsabilidad_fiscal')::boolean,
    false
  );

  v_terminos_version := NULLIF(trim(NEW.raw_user_meta_data->>'terminos_version'), '');
  v_privacidad_version := NULLIF(trim(NEW.raw_user_meta_data->>'privacidad_version'), '');
  v_cancelaciones_version := NULLIF(trim(NEW.raw_user_meta_data->>'cancelaciones_version'), '');
  v_legal_version := NULLIF(trim(NEW.raw_user_meta_data->>'legal_docs_version'), '');
  v_consent_ip := NULLIF(trim(NEW.raw_user_meta_data->>'consent_ip'), '');
  v_role := COALESCE(NEW.raw_user_meta_data->>'role', 'cliente');
  v_tipo_proveedor := NULLIF(trim(NEW.raw_user_meta_data->>'tipo_proveedor'), '');
  v_nif_cif := NULLIF(trim(NEW.raw_user_meta_data->>'nif_cif'), '');

  IF v_role IS DISTINCT FROM 'proveedor' THEN
    v_tipo_proveedor := NULL;
    v_nif_cif := NULL;
  ELSIF v_tipo_proveedor IS DISTINCT FROM 'profesional' THEN
    v_nif_cif := NULL;
  END IF;

  IF v_cancelaciones_version IS NULL THEN
    v_cancelaciones_version := COALESCE(v_legal_version, v_terminos_version);
  END IF;

  INSERT INTO public.profiles (
    id,
    nombre,
    apellido,
    role,
    codigo_referido,
    reservas_sin_comision_cliente,
    reservas_sin_comision_proveedor,
    acepto_terminos_at,
    terminos_version,
    acepto_privacidad_at,
    privacidad_version,
    tipo_proveedor,
    nif_cif
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'nombre', split_part(NEW.email, '@', 1)),
    COALESCE(NEW.raw_user_meta_data->>'apellido', ''),
    v_role,
    'HH-' || upper(substring(COALESCE(NEW.raw_user_meta_data->>'nombre', split_part(NEW.email, '@', 1)) from 1 for 4)) || floor(random() * 9000 + 1000)::text,
    3,
    3,
    CASE WHEN v_acepta_terminos AND v_terminos_version IS NOT NULL THEN v_now ELSE NULL END,
    CASE WHEN v_acepta_terminos AND v_terminos_version IS NOT NULL THEN v_terminos_version ELSE NULL END,
    CASE WHEN v_acepta_privacidad AND v_privacidad_version IS NOT NULL THEN v_now ELSE NULL END,
    CASE WHEN v_acepta_privacidad AND v_privacidad_version IS NOT NULL THEN v_privacidad_version ELSE NULL END,
    v_tipo_proveedor,
    v_nif_cif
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

  IF v_role = 'proveedor' AND v_acepta_veracidad AND COALESCE(v_legal_version, v_terminos_version) IS NOT NULL THEN
    INSERT INTO public.user_consents (user_id, document_type, document_version, accepted_at, source, ip_address)
    VALUES (NEW.id, 'veracidad_normativa', COALESCE(v_legal_version, v_terminos_version), v_now, 'registro', v_consent_ip);
  END IF;

  IF v_role = 'proveedor' AND v_acepta_stripe AND COALESCE(v_legal_version, v_terminos_version) IS NOT NULL THEN
    INSERT INTO public.user_consents (user_id, document_type, document_version, accepted_at, source, ip_address)
    VALUES (NEW.id, 'stripe_connect', COALESCE(v_legal_version, v_terminos_version), v_now, 'registro', v_consent_ip);
  END IF;

  IF v_role = 'proveedor' AND v_acepta_fiscal AND COALESCE(v_legal_version, v_terminos_version) IS NOT NULL THEN
    INSERT INTO public.user_consents (user_id, document_type, document_version, accepted_at, source, ip_address)
    VALUES (NEW.id, 'responsabilidad_fiscal', COALESCE(v_legal_version, v_terminos_version), v_now, 'registro', v_consent_ip);
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();
