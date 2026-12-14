-- Descuento 5 € alojamiento (mín. 60 €): premio referido + bienvenida.
-- Reutiliza referido_cupos con tipo 'descuento_alojamiento'.
-- El proveedor cobra precio_base completo; el descuento lo asume Home&Heart
-- (reduce solo lo que paga el cliente en tarjeta, como credito_aplicado).

-- ---------------------------------------------------------------------------
-- Columnas auxiliares
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS descuento_alojamiento_bienvenida_at timestamptz;

COMMENT ON COLUMN public.profiles.descuento_alojamiento_bienvenida_at IS
  'Idempotencia: cuándo se concedió el descuento de bienvenida (5 € alojamiento).';

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS descuento_alojamiento_aplicado numeric(10,2);

COMMENT ON COLUMN public.bookings.descuento_alojamiento_aplicado IS
  '€ de descuento alojamiento aplicados al cliente (Home&Heart). No reduce el payout del proveedor.';

ALTER TABLE public.referido_cupos
  ADD COLUMN IF NOT EXISTS origen text NOT NULL DEFAULT 'referido';

ALTER TABLE public.referido_cupos
  DROP CONSTRAINT IF EXISTS referido_cupos_origen_check;

ALTER TABLE public.referido_cupos
  ADD CONSTRAINT referido_cupos_origen_check
  CHECK (origen IN ('referido', 'bienvenida'));

COMMENT ON COLUMN public.referido_cupos.origen IS
  'referido = premio por invitación; bienvenida = 5 € primera reserva alojamiento.';

-- ---------------------------------------------------------------------------
-- Ampliar tipo de cupo
-- ---------------------------------------------------------------------------
ALTER TABLE public.referido_cupos
  DROP CONSTRAINT IF EXISTS referido_cupos_tipo_check;

ALTER TABLE public.referido_cupos
  ADD CONSTRAINT referido_cupos_tipo_check
  CHECK (tipo IN ('cliente', 'proveedor', 'descuento_alojamiento'));

-- ---------------------------------------------------------------------------
-- grant_referido_cupo: soporta descuento_alojamiento (sin tocar contadores sin comisión)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.grant_referido_cupo(
  p_referidor_id uuid,
  p_tipo text,
  p_log_id uuid DEFAULT NULL,
  p_concedido_at timestamptz DEFAULT now(),
  p_origen text DEFAULT 'referido'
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
  v_origen text;
BEGIN
  IF p_referidor_id IS NULL
     OR p_tipo NOT IN ('cliente', 'proveedor', 'descuento_alojamiento') THEN
    RAISE EXCEPTION 'grant_referido_cupo: parámetros inválidos';
  END IF;

  v_origen := COALESCE(NULLIF(trim(p_origen), ''), 'referido');
  IF v_origen NOT IN ('referido', 'bienvenida') THEN
    RAISE EXCEPTION 'grant_referido_cupo: origen inválido';
  END IF;

  v_concedido := COALESCE(p_concedido_at, now());
  v_caduca := v_concedido + interval '6 months';

  PERFORM 1 FROM public.profiles WHERE id = p_referidor_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'grant_referido_cupo: referidor no encontrado';
  END IF;

  IF p_tipo IN ('cliente', 'proveedor') THEN
    v_column := CASE
      WHEN p_tipo = 'cliente' THEN 'reservas_sin_comision_cliente'
      ELSE 'reservas_sin_comision_proveedor'
    END;

    EXECUTE format(
      'UPDATE public.profiles
       SET %I = COALESCE(%I, 0) + 1
       WHERE id = $1',
      v_column, v_column
    )
    USING p_referidor_id;
  END IF;

  INSERT INTO public.referido_cupos (
    referidor_id, log_id, tipo, concedido_at, caduca_at, estado, origen
  )
  VALUES (
    p_referidor_id, p_log_id, p_tipo, v_concedido, v_caduca, 'disponible', v_origen
  )
  RETURNING id INTO v_cupo_id;

  RETURN v_cupo_id;
END;
$$;

COMMENT ON FUNCTION public.grant_referido_cupo(uuid, text, uuid, timestamptz, text) IS
  'Concede cupo (cliente/proveedor/descuento_alojamiento). Solo sin comisión incrementa contadores de perfil.';

REVOKE ALL ON FUNCTION public.grant_referido_cupo(uuid, text, uuid, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.grant_referido_cupo(uuid, text, uuid, timestamptz) FROM anon, authenticated;
-- Nueva firma con p_origen
REVOKE ALL ON FUNCTION public.grant_referido_cupo(uuid, text, uuid, timestamptz, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.grant_referido_cupo(uuid, text, uuid, timestamptz, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_referido_cupo(uuid, text, uuid, timestamptz, text) TO service_role;
-- Compat: llamadas de 4 args siguen resolviendo si dejamos overload; drop old if conflict.
DROP FUNCTION IF EXISTS public.grant_referido_cupo(uuid, text, uuid, timestamptz);

-- Recreate 4-arg wrapper calling 5-arg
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
BEGIN
  RETURN public.grant_referido_cupo(
    p_referidor_id, p_tipo, p_log_id, p_concedido_at, 'referido'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.grant_referido_cupo(uuid, text, uuid, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.grant_referido_cupo(uuid, text, uuid, timestamptz) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_referido_cupo(uuid, text, uuid, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.grant_referido_cupo(uuid, text, uuid, timestamptz, text) TO service_role;

-- ---------------------------------------------------------------------------
-- consume_referido_cupo_fifo: admite descuento_alojamiento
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
  IF p_referidor_id IS NULL
     OR p_tipo NOT IN ('cliente', 'proveedor', 'descuento_alojamiento') THEN
    RAISE EXCEPTION 'consume_referido_cupo_fifo: parámetros inválidos';
  END IF;

  IF p_claim_key IS NOT NULL AND length(trim(p_claim_key)) > 0 THEN
    SELECT id INTO v_existing
    FROM public.referido_cupos
    WHERE claim_key = p_claim_key
      AND referidor_id = p_referidor_id
      AND tipo = p_tipo
      AND estado IN ('usado', 'caducado', 'retirado')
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
      AND estado IN ('usado', 'caducado', 'retirado')
    LIMIT 1;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  PERFORM 1 FROM public.profiles WHERE id = p_referidor_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF p_claim_key IS NOT NULL AND length(trim(p_claim_key)) > 0 THEN
    SELECT id INTO v_existing
    FROM public.referido_cupos
    WHERE claim_key = p_claim_key
      AND referidor_id = p_referidor_id
      AND tipo = p_tipo
      AND estado IN ('usado', 'caducado', 'retirado')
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

-- ---------------------------------------------------------------------------
-- expire_referido_cupo: no toca contadores sin comisión si es descuento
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

  IF v_row.tipo IN ('cliente', 'proveedor') THEN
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
  END IF;

  RETURN true;
END;
$$;

-- ---------------------------------------------------------------------------
-- retirar_premio_referido: no descuenta contadores sin comisión si el cupo
-- es descuento_alojamiento
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.retirar_premio_referido(
  p_booking_id uuid,
  p_motivo text DEFAULT 'cancelacion'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_motivo text;
  v_log public.referidos_premios_log%ROWTYPE;
  v_cupo public.referido_cupos%ROWTYPE;
  v_column text;
  v_now timestamptz := now();
BEGIN
  IF p_booking_id IS NULL THEN
    RAISE EXCEPTION 'retirar_premio_referido: p_booking_id requerido';
  END IF;

  v_motivo := COALESCE(NULLIF(trim(p_motivo), ''), 'cancelacion');
  IF char_length(v_motivo) > 120 THEN
    v_motivo := left(v_motivo, 120);
  END IF;

  SELECT * INTO v_log
  FROM public.referidos_premios_log
  WHERE booking_id = p_booking_id
    AND resultado IN ('retirado', 'revision')
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', true,
      'action', 'already',
      'resultado', v_log.resultado,
      'log_id', v_log.id,
      'notify', false
    );
  END IF;

  SELECT * INTO v_log
  FROM public.referidos_premios_log
  WHERE booking_id = p_booking_id
    AND resultado = 'concedido'
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND THEN
    SELECT * INTO v_cupo
    FROM public.referido_cupos
    WHERE log_id = v_log.id
    ORDER BY concedido_at DESC
    LIMIT 1;

    IF FOUND AND v_cupo.estado = 'usado' THEN
      UPDATE public.referidos_premios_log
      SET
        resultado = 'revision',
        resuelto_motivo = v_motivo,
        resuelto_at = NULL,
        resolucion = NULL
      WHERE id = v_log.id;

      RETURN jsonb_build_object(
        'ok', true,
        'action', 'revision',
        'log_id', v_log.id,
        'cupo_id', v_cupo.id,
        'referidor_id', v_log.referidor_id,
        'notify', false
      );
    END IF;

    IF FOUND AND v_cupo.estado = 'disponible' THEN
      UPDATE public.referido_cupos
      SET estado = 'retirado'
      WHERE id = v_cupo.id
        AND estado = 'disponible';

      IF NOT FOUND THEN
        UPDATE public.referidos_premios_log
        SET
          resultado = 'revision',
          resuelto_motivo = v_motivo,
          resuelto_at = NULL,
          resolucion = NULL
        WHERE id = v_log.id;

        RETURN jsonb_build_object(
          'ok', true,
          'action', 'revision',
          'log_id', v_log.id,
          'cupo_id', v_cupo.id,
          'referidor_id', v_log.referidor_id,
          'notify', false,
          'race', true
        );
      END IF;

      IF v_cupo.tipo IN ('cliente', 'proveedor') THEN
        v_column := CASE
          WHEN v_cupo.tipo = 'proveedor' THEN 'reservas_sin_comision_proveedor'
          ELSE 'reservas_sin_comision_cliente'
        END;

        PERFORM 1 FROM public.profiles WHERE id = v_log.referidor_id FOR UPDATE;

        EXECUTE format(
          'UPDATE public.profiles
           SET %I = GREATEST(COALESCE(%I, 0) - 1, 0)
           WHERE id = $1',
          v_column, v_column
        )
        USING v_log.referidor_id;
      END IF;

      UPDATE public.referidos_premios_log
      SET
        resultado = 'retirado',
        resuelto_motivo = v_motivo,
        resuelto_at = v_now,
        resolucion = 'retirado'
      WHERE id = v_log.id;

      RETURN jsonb_build_object(
        'ok', true,
        'action', 'retirado',
        'log_id', v_log.id,
        'cupo_id', v_cupo.id,
        'referidor_id', v_log.referidor_id,
        'tipo', v_cupo.tipo,
        'notify', true
      );
    END IF;

    UPDATE public.referidos_premios_log
    SET
      resultado = 'retirado',
      resuelto_motivo = v_motivo,
      resuelto_at = v_now,
      resolucion = 'retirado'
    WHERE id = v_log.id
      AND resultado = 'concedido';

    RETURN jsonb_build_object(
      'ok', true,
      'action', 'retirado_sin_cupo',
      'log_id', v_log.id,
      'cupo_id', v_cupo.id,
      'cupo_estado', v_cupo.estado,
      'referidor_id', v_log.referidor_id,
      'notify', false
    );
  END IF;

  SELECT * INTO v_log
  FROM public.referidos_premios_log
  WHERE booking_id = p_booking_id
    AND resultado = 'retenido'
    AND resuelto_at IS NULL
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND THEN
    UPDATE public.referidos_premios_log
    SET
      resultado = 'denegado',
      motivo = v_motivo,
      resuelto_motivo = v_motivo,
      resuelto_at = v_now,
      resolucion = 'denegado'
    WHERE id = v_log.id
      AND resultado = 'retenido'
      AND resuelto_at IS NULL;

    UPDATE public.profiles
    SET premio_denegado_motivo = v_motivo
    WHERE id = v_log.referido_id
      AND referido_premiado = false;

    RETURN jsonb_build_object(
      'ok', true,
      'action', 'denegado',
      'log_id', v_log.id,
      'referidor_id', v_log.referidor_id,
      'notify', false
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'action', 'noop',
    'notify', false
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- Marca cupo de descuento USADO en una reserva como retirado (reembolso)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.retirar_cupo_usado_en_booking(
  p_booking_id uuid,
  p_tipo text DEFAULT 'descuento_alojamiento'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cupo public.referido_cupos%ROWTYPE;
BEGIN
  IF p_booking_id IS NULL THEN
    RAISE EXCEPTION 'retirar_cupo_usado_en_booking: p_booking_id requerido';
  END IF;

  SELECT * INTO v_cupo
  FROM public.referido_cupos
  WHERE booking_id = p_booking_id
    AND tipo = COALESCE(NULLIF(trim(p_tipo), ''), 'descuento_alojamiento')
    AND estado = 'usado'
  FOR UPDATE
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', true, 'action', 'noop');
  END IF;

  UPDATE public.referido_cupos
  SET estado = 'retirado'
  WHERE id = v_cupo.id
    AND estado = 'usado';

  RETURN jsonb_build_object(
    'ok', true,
    'action', 'retirado',
    'cupo_id', v_cupo.id
  );
END;
$$;

COMMENT ON FUNCTION public.retirar_cupo_usado_en_booking(uuid, text) IS
  'En reembolso: el descuento usado en la reserva se retira (no se reabre). Solo service_role.';

REVOKE ALL ON FUNCTION public.retirar_cupo_usado_en_booking(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.retirar_cupo_usado_en_booking(uuid, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.retirar_cupo_usado_en_booking(uuid, text) TO service_role;
