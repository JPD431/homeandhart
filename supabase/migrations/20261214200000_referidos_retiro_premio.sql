-- Retiro de premio de referido si la reserva origen se cancela / reembolsa /
-- resuelve a favor del cliente. Idempotente. Solo service_role.
-- booking_id de origen ya vive en referidos_premios_log (no hace falta en cupos;
-- cupos.booking_id es la reserva donde se CONSUMIÓ el cupo).

-- ---------------------------------------------------------------------------
-- Ampliar CHECKs
-- ---------------------------------------------------------------------------
ALTER TABLE public.referido_cupos
  DROP CONSTRAINT IF EXISTS referido_cupos_estado_check;

ALTER TABLE public.referido_cupos
  ADD CONSTRAINT referido_cupos_estado_check
  CHECK (estado IN ('disponible', 'usado', 'caducado', 'retirado'));

ALTER TABLE public.referidos_premios_log
  DROP CONSTRAINT IF EXISTS referidos_premios_log_resultado_check;

ALTER TABLE public.referidos_premios_log
  ADD CONSTRAINT referidos_premios_log_resultado_check
  CHECK (resultado IN (
    'concedido',
    'denegado',
    'retenido',
    'retirado',
    'revision'
  ));

ALTER TABLE public.referidos_premios_log
  ADD COLUMN IF NOT EXISTS resuelto_motivo text;

COMMENT ON COLUMN public.referidos_premios_log.resuelto_motivo IS
  'Motivo del retiro / denegación automática o de la marca de revisión (p. ej. cancelacion, reembolso_total).';

CREATE INDEX IF NOT EXISTS referidos_premios_log_revision_pendiente_idx
  ON public.referidos_premios_log (created_at DESC)
  WHERE resultado = 'revision' AND resuelto_at IS NULL;

ALTER TABLE public.referidos_premios_log
  DROP CONSTRAINT IF EXISTS referidos_premios_log_resolucion_check;

ALTER TABLE public.referidos_premios_log
  ADD CONSTRAINT referidos_premios_log_resolucion_check
  CHECK (
    resolucion IS NULL
    OR resolucion IN ('concedido', 'denegado', 'retirado')
  );

-- ---------------------------------------------------------------------------
-- retirar_premio_referido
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

  -- Idempotencia: ya retirado / ya marcado a revisión por esta reserva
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

  -- Premio concedido ligado a la reserva del invitado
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

    -- Cupo ya usado: no retirar ni saldo negativo → revisión admin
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

    -- Cupo disponible: retirar + descontar contador (nunca < 0)
    IF FOUND AND v_cupo.estado = 'disponible' THEN
      UPDATE public.referido_cupos
      SET estado = 'retirado'
      WHERE id = v_cupo.id
        AND estado = 'disponible';

      IF NOT FOUND THEN
        -- Carrera: otro proceso lo usó → revisión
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

    -- Cupo caducado / retirado / ausente: solo marcar log (sin tocar contador)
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

  -- Premios retenidos / pendientes sin conceder → denegado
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

COMMENT ON FUNCTION public.retirar_premio_referido(uuid, text) IS
  'Retira premio de referido ligado a booking_id (origen). disponible→retirado+contador; usado→revision; retenido→denegado. Idempotente. Solo service_role.';

REVOKE ALL ON FUNCTION public.retirar_premio_referido(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.retirar_premio_referido(uuid, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.retirar_premio_referido(uuid, text) TO service_role;
