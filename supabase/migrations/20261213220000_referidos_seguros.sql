-- Referidos seguros: códigos no adivinables, log de premios, motivo denegación.
-- Solo escribe el servidor con service role; no GRANT a authenticated.

-- ---------------------------------------------------------------------------
-- Generador de códigos: HH- + 8 chars (sin 0/O/1/I/L)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_codigo_referido()
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  result text;
  i int;
  collides boolean;
BEGIN
  LOOP
    result := 'HH-';
    FOR i IN 1..8 LOOP
      result := result || substr(
        alphabet,
        1 + floor(random() * length(alphabet))::int,
        1
      );
    END LOOP;
    SELECT EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.codigo_referido = result
    ) INTO collides;
    EXIT WHEN NOT collides;
  END LOOP;
  RETURN result;
END;
$$;

COMMENT ON FUNCTION public.generate_codigo_referido() IS
  'Código de referido HH- + 8 caracteres aleatorios (alfabeto sin 0/O/1/I/L).';

-- ---------------------------------------------------------------------------
-- handle_new_user: mismos consentimientos; solo cambia generación de código.
-- (Copia de 20261201180000_provider_registration.sql con generate_codigo_referido())
-- ---------------------------------------------------------------------------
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
    public.generate_codigo_referido(),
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

-- ---------------------------------------------------------------------------
-- Motivo de la última denegación en el perfil del invitado
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS premio_denegado_motivo text;

COMMENT ON COLUMN public.profiles.premio_denegado_motivo IS
  'Último motivo de denegación del premio de referido (p. ej. tope_anual). Solo service role.';

-- ---------------------------------------------------------------------------
-- Log de premios concedidos / denegados
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.referidos_premios_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referido_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  referidor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  booking_id uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
  resultado text NOT NULL,
  motivo text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT referidos_premios_log_resultado_check
    CHECK (resultado IN ('concedido', 'denegado'))
);

CREATE INDEX IF NOT EXISTS referidos_premios_log_referidor_concedido_idx
  ON public.referidos_premios_log (referidor_id, created_at DESC)
  WHERE resultado = 'concedido';

CREATE INDEX IF NOT EXISTS referidos_premios_log_referido_idx
  ON public.referidos_premios_log (referido_id, created_at DESC);

COMMENT ON TABLE public.referidos_premios_log IS
  'Auditoría de premios de referido (concedido/denegado). Solo service role.';

ALTER TABLE public.referidos_premios_log ENABLE ROW LEVEL SECURITY;
