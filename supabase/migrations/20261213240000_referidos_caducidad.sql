-- Caducidad 6 meses de cupos de premio de referido (sin comisión).
-- Solo service role; RLS on; sin GRANT a authenticated.
-- No toca credito_disponible.

-- ---------------------------------------------------------------------------
-- Ledger de cupos de referido
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.referido_cupos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referidor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  log_id uuid REFERENCES public.referidos_premios_log(id) ON DELETE SET NULL,
  tipo text NOT NULL,
  concedido_at timestamptz NOT NULL DEFAULT now(),
  caduca_at timestamptz NOT NULL,
  estado text NOT NULL DEFAULT 'disponible',
  booking_id uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
  claim_key text,
  aviso30_at timestamptz,
  usado_at timestamptz,
  caducado_at timestamptz,
  CONSTRAINT referido_cupos_tipo_check CHECK (tipo IN ('cliente', 'proveedor')),
  CONSTRAINT referido_cupos_estado_check CHECK (estado IN ('disponible', 'usado', 'caducado'))
);

CREATE INDEX IF NOT EXISTS referido_cupos_disponibles_fifo_idx
  ON public.referido_cupos (referidor_id, tipo, caduca_at)
  WHERE estado = 'disponible';

CREATE INDEX IF NOT EXISTS referido_cupos_claim_key_idx
  ON public.referido_cupos (claim_key)
  WHERE claim_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS referido_cupos_booking_id_idx
  ON public.referido_cupos (booking_id)
  WHERE booking_id IS NOT NULL;

COMMENT ON TABLE public.referido_cupos IS
  'Cupos de reserva sin comisión originados por premio de referido. Caducan a los 6 meses. Solo service role.';
COMMENT ON COLUMN public.referido_cupos.claim_key IS
  'Idempotency key del claim sin_comision (enlaza consumo antes de tener booking_id).';

ALTER TABLE public.referido_cupos ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Conceder cupo + incrementar contador (atómico)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.grant_referido_cupo(
  p_referidor_id uuid,
  p_tipo text,
  p_log_id uuid DEFAULT NULL,
  p_concedido_at timestamptz DEFAULT now()
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_concedido timestamptz;
  v_caduca timestamptz;
  v_column text;
  v_cupo_id uuid;
BEGIN
  IF p_referidor_id IS NULL OR p_tipo NOT IN ('cliente', 'proveedor') THEN
    RAISE EXCEPTION 'grant_referido_cupo: parámetros inválidos';
  END IF;

  v_concedido := COALESCE(p_concedido_at, now());
  v_caduca := v_concedido + interval '6 months';
  v_column := CASE
    WHEN p_tipo = 'cliente' THEN 'reservas_sin_comision_cliente'
    ELSE 'reservas_sin_comision_proveedor'
  END;

  PERFORM 1 FROM public.profiles WHERE id = p_referidor_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'grant_referido_cupo: referidor no encontrado';
  END IF;

  EXECUTE format(
    'UPDATE public.profiles
     SET %I = COALESCE(%I, 0) + 1
     WHERE id = $1',
    v_column, v_column
  )
  USING p_referidor_id;

  INSERT INTO public.referido_cupos (
    referidor_id, log_id, tipo, concedido_at, caduca_at, estado
  )
  VALUES (
    p_referidor_id, p_log_id, p_tipo, v_concedido, v_caduca, 'disponible'
  )
  RETURNING id INTO v_cupo_id;

  RETURN v_cupo_id;
END;
$$;

COMMENT ON FUNCTION public.grant_referido_cupo(uuid, text, uuid, timestamptz) IS
  'Premio referido: +1 contador sin comisión + fila referido_cupos (caduca +6 meses).';

REVOKE ALL ON FUNCTION public.grant_referido_cupo(uuid, text, uuid, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.grant_referido_cupo(uuid, text, uuid, timestamptz) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_referido_cupo(uuid, text, uuid, timestamptz) TO service_role;

-- ---------------------------------------------------------------------------
-- Consumir FIFO un cupo disponible (idempotente por claim_key / booking_id)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.consume_referido_cupo_fifo(
  p_referidor_id uuid,
  p_tipo text,
  p_booking_id uuid DEFAULT NULL,
  p_claim_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing uuid;
  v_cupo_id uuid;
BEGIN
  IF p_referidor_id IS NULL OR p_tipo NOT IN ('cliente', 'proveedor') THEN
    RAISE EXCEPTION 'consume_referido_cupo_fifo: parámetros inválidos';
  END IF;

  IF p_claim_key IS NOT NULL AND length(trim(p_claim_key)) > 0 THEN
    SELECT id INTO v_existing
    FROM public.referido_cupos
    WHERE claim_key = p_claim_key
      AND referidor_id = p_referidor_id
      AND tipo = p_tipo
      AND estado IN ('usado', 'caducado')
    LIMIT 1;
    IF FOUND THEN
      IF p_booking_id IS NOT NULL THEN
        UPDATE public.referido_cupos
        SET booking_id = COALESCE(booking_id, p_booking_id)
        WHERE id = v_existing;
      END IF;
      RETURN v_existing;
    END IF;
  END IF;

  IF p_booking_id IS NOT NULL THEN
    SELECT id INTO v_existing
    FROM public.referido_cupos
    WHERE booking_id = p_booking_id
      AND referidor_id = p_referidor_id
      AND tipo = p_tipo
      AND estado IN ('usado', 'caducado')
    LIMIT 1;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  PERFORM 1 FROM public.profiles WHERE id = p_referidor_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  -- Re-check idempotencia tras lock
  IF p_claim_key IS NOT NULL AND length(trim(p_claim_key)) > 0 THEN
    SELECT id INTO v_existing
    FROM public.referido_cupos
    WHERE claim_key = p_claim_key
      AND referidor_id = p_referidor_id
      AND tipo = p_tipo
      AND estado IN ('usado', 'caducado')
    LIMIT 1;
    IF FOUND THEN
      IF p_booking_id IS NOT NULL THEN
        UPDATE public.referido_cupos
        SET booking_id = COALESCE(booking_id, p_booking_id)
        WHERE id = v_existing;
      END IF;
      RETURN v_existing;
    END IF;
  END IF;

  SELECT id INTO v_cupo_id
  FROM public.referido_cupos
  WHERE referidor_id = p_referidor_id
    AND tipo = p_tipo
    AND estado = 'disponible'
    AND caduca_at > now()
  ORDER BY caduca_at ASC, concedido_at ASC
  FOR UPDATE SKIP LOCKED
  LIMIT 1;

  IF v_cupo_id IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE public.referido_cupos
  SET
    estado = 'usado',
    usado_at = now(),
    booking_id = p_booking_id,
    claim_key = NULLIF(trim(COALESCE(p_claim_key, '')), '')
  WHERE id = v_cupo_id;

  RETURN v_cupo_id;
END;
$$;

COMMENT ON FUNCTION public.consume_referido_cupo_fifo(uuid, text, uuid, text) IS
  'Marca FIFO el cupo referido disponible más próximo a caducar. No-op si no hay fila (bienvenida).';

REVOKE ALL ON FUNCTION public.consume_referido_cupo_fifo(uuid, text, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consume_referido_cupo_fifo(uuid, text, uuid, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_referido_cupo_fifo(uuid, text, uuid, text) TO service_role;

-- ---------------------------------------------------------------------------
-- Restaurar cupo usado al cancelar (o caducar si ya pasó caduca_at)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.restore_referido_cupo_on_cancel(
  p_booking_id uuid DEFAULT NULL,
  p_claim_key text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.referido_cupos%ROWTYPE;
BEGIN
  IF p_booking_id IS NULL AND (p_claim_key IS NULL OR length(trim(p_claim_key)) = 0) THEN
    RETURN 'not_found';
  END IF;

  IF p_booking_id IS NOT NULL THEN
    SELECT * INTO v_row
    FROM public.referido_cupos
    WHERE booking_id = p_booking_id
      AND estado = 'usado'
    FOR UPDATE
    LIMIT 1;
  END IF;

  IF NOT FOUND AND p_claim_key IS NOT NULL AND length(trim(p_claim_key)) > 0 THEN
    SELECT * INTO v_row
    FROM public.referido_cupos
    WHERE claim_key = p_claim_key
      AND estado = 'usado'
    FOR UPDATE
    LIMIT 1;
  END IF;

  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;

  IF v_row.caduca_at <= now() THEN
    UPDATE public.referido_cupos
    SET
      estado = 'caducado',
      caducado_at = now(),
      booking_id = NULL,
      usado_at = NULL,
      claim_key = NULL
    WHERE id = v_row.id;
    RETURN 'expired';
  END IF;

  UPDATE public.referido_cupos
  SET
    estado = 'disponible',
    booking_id = NULL,
    usado_at = NULL,
    claim_key = NULL
  WHERE id = v_row.id;

  RETURN 'reopened';
END;
$$;

COMMENT ON FUNCTION public.restore_referido_cupo_on_cancel(uuid, text) IS
  'Al cancelar: reabre cupo usado, o lo marca caducado si ya pasó caduca_at (sin devolver contador).';

REVOKE ALL ON FUNCTION public.restore_referido_cupo_on_cancel(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.restore_referido_cupo_on_cancel(uuid, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.restore_referido_cupo_on_cancel(uuid, text) TO service_role;

-- ---------------------------------------------------------------------------
-- Descartar claim sin restaurar contador (cupo referido ya caducado al cancelar)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.discard_sin_comision_claim(
  p_idempotency_key text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted int;
BEGIN
  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) = 0 THEN
    RETURN false;
  END IF;

  DELETE FROM public.sin_comision_claims
  WHERE idempotency_key = p_idempotency_key;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted > 0;
END;
$$;

COMMENT ON FUNCTION public.discard_sin_comision_claim(text) IS
  'Borra el claim sin_comision sin devolver cupo al contador (p. ej. cupo referido caducado).';

REVOKE ALL ON FUNCTION public.discard_sin_comision_claim(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.discard_sin_comision_claim(text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.discard_sin_comision_claim(text) TO service_role;

-- ---------------------------------------------------------------------------
-- Caducar un cupo disponible y restar contador (idempotente)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.expire_referido_cupo(p_cupo_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.referido_cupos%ROWTYPE;
  v_column text;
BEGIN
  IF p_cupo_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT * INTO v_row
  FROM public.referido_cupos
  WHERE id = p_cupo_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_row.estado <> 'disponible' THEN
    RETURN false;
  END IF;

  IF v_row.caduca_at > now() THEN
    RETURN false;
  END IF;

  UPDATE public.referido_cupos
  SET estado = 'caducado', caducado_at = now()
  WHERE id = p_cupo_id;

  v_column := CASE
    WHEN v_row.tipo = 'cliente' THEN 'reservas_sin_comision_cliente'
    ELSE 'reservas_sin_comision_proveedor'
  END;

  PERFORM 1 FROM public.profiles WHERE id = v_row.referidor_id FOR UPDATE;

  EXECUTE format(
    'UPDATE public.profiles
     SET %I = GREATEST(0, COALESCE(%I, 0) - 1)
     WHERE id = $1',
    v_column, v_column
  )
  USING v_row.referidor_id;

  RETURN true;
END;
$$;

COMMENT ON FUNCTION public.expire_referido_cupo(uuid) IS
  'Pasa cupo disponible caducado a caducado y resta 1 al contador (mínimo 0).';

REVOKE ALL ON FUNCTION public.expire_referido_cupo(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.expire_referido_cupo(uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_referido_cupo(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- delete_account_anonymize: borrar cupos del usuario (perfil no se elimina)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_account_anonymize(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_active int;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'delete_account_anonymize: p_user_id requerido';
  END IF;

  SELECT count(*)::int INTO v_active
  FROM public.bookings b
  LEFT JOIN public.services s ON s.id = b.service_id
  WHERE (b.cliente_id = p_user_id OR s.proveedor_id = p_user_id)
    AND (
      b.estado IN ('pendiente', 'confirmada', 'en_curso')
      OR (
        b.pago_liberado_at IS NULL
        AND b.estado NOT IN (
          'cancelada',
          'cancelada_proveedor',
          'cancelada_garantia',
          'rechazada'
        )
      )
    );

  IF v_active > 0 THEN
    RAISE EXCEPTION 'active_bookings:%', v_active
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
    RETURN jsonb_build_object('ok', true, 'already', true);
  END IF;

  UPDATE public.bookings
  SET
    mensaje = NULL,
    comentario_problema = NULL,
    direccion_cliente_a_definir = NULL
  WHERE cliente_id = p_user_id;

  DELETE FROM public.booking_contact_cliente bcc
  USING public.bookings b
  WHERE bcc.booking_id = b.id
    AND b.cliente_id = p_user_id;

  UPDATE public.messages
  SET content = '[mensaje eliminado]'
  WHERE sender_id = p_user_id;

  UPDATE public.reviews
  SET comentario = NULL
  WHERE cliente_id = p_user_id;

  DELETE FROM public.user_card_fingerprints WHERE user_id = p_user_id;
  DELETE FROM public.referido_cupos WHERE referidor_id = p_user_id;
  UPDATE public.user_consents
  SET ip_address = NULL
  WHERE user_id = p_user_id;

  UPDATE public.profiles
  SET
    nombre = 'Usuario eliminado',
    apellido = NULL,
    telefono = NULL,
    email_contacto = NULL,
    ciudad = NULL,
    location_zone = NULL,
    descripcion = NULL,
    idiomas = NULL,
    foto_perfil = NULL,
    necesidades = NULL,
    doc_dni_url = NULL,
    doc_antecedentes_url = NULL,
    doc_antecedentes_sexuales_url = NULL,
    codigo_referido = NULL,
    stripe_customer_id = NULL,
    stripe_account_id = NULL,
    credito_disponible = 0,
    verificado = false,
    cobros_activos = false,
    ninos_documentacion_aprobada = false,
    mascotas_documentacion_aprobada = false,
    dni_estado = 'pendiente',
    dni_verificado_at = NULL,
    dni_verificado_por = NULL,
    mayor_de_edad_confirmada = false,
    acepto_terminos_at = NULL,
    terminos_version = NULL,
    acepto_privacidad_at = NULL,
    privacidad_version = NULL
  WHERE id = p_user_id;

  RETURN jsonb_build_object('ok', true, 'user_id', p_user_id);
END;
$$;

COMMENT ON FUNCTION public.delete_account_anonymize(uuid) IS
  'RGPD: anonimiza perfil/mensajes/reseñas/reservas; borra huellas, cupos de referido e IPs. Solo service_role.';

REVOKE ALL ON FUNCTION public.delete_account_anonymize(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_account_anonymize(uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_account_anonymize(uuid) TO service_role;
