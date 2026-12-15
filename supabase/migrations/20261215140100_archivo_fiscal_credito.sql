-- Amplía had_money en delete_account_anonymize:
-- archiva también reservas solo-crédito (precio_total > 0 no canceladas sin cobro)
-- y movimientos en credito_abonos / credito_debitos.
-- Firma: (p_user_id uuid, p_motivo text DEFAULT 'borrado_usuario'). Sin sobrecargas.

CREATE OR REPLACE FUNCTION public.delete_account_anonymize(
  p_user_id uuid,
  p_motivo text DEFAULT 'borrado_usuario'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_active int;
  v_motivo text;
  v_profile public.profiles%ROWTYPE;
  v_had_money boolean := false;
  v_archivado boolean := false;
  v_already_archivo boolean := false;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'delete_account_anonymize: p_user_id requerido';
  END IF;

  v_motivo := COALESCE(NULLIF(trim(p_motivo), ''), 'borrado_usuario');
  IF v_motivo NOT IN ('borrado_usuario', 'inactividad') THEN
    RAISE EXCEPTION 'delete_account_anonymize: motivo inválido %', v_motivo;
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

  SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id;

  -- ¿Hubo movimiento de dinero?
  -- 1) Stripe Connect
  -- 2) Reserva con precio_total > 0 que no esté cancelada/rechazada sin cobro
  --    (sin PI, sin liberado, sin transferido, sin crédito aplicado)
  -- 3) Movimientos en ledgers de crédito
  IF NULLIF(trim(COALESCE(v_profile.stripe_account_id, '')), '') IS NOT NULL THEN
    v_had_money := true;
  ELSE
    SELECT EXISTS (
      SELECT 1
      FROM public.bookings b
      LEFT JOIN public.services s ON s.id = b.service_id
      WHERE (b.cliente_id = p_user_id OR s.proveedor_id = p_user_id)
        AND COALESCE(b.precio_total, 0) > 0
        AND NOT (
          b.estado IN (
            'cancelada',
            'cancelada_proveedor',
            'cancelada_garantia',
            'rechazada'
          )
          AND NULLIF(trim(COALESCE(b.payment_intent_id, '')), '') IS NULL
          AND b.pago_liberado_at IS NULL
          AND COALESCE(b.importe_transferido, 0) = 0
          AND COALESCE(b.credito_aplicado, 0) = 0
        )
    ) INTO v_had_money;

    IF NOT v_had_money THEN
      SELECT (
        EXISTS (SELECT 1 FROM public.credito_debitos d WHERE d.user_id = p_user_id)
        OR EXISTS (SELECT 1 FROM public.credito_abonos a WHERE a.user_id = p_user_id)
      ) INTO v_had_money;
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM public.archivo_fiscal WHERE user_id = p_user_id) THEN
    v_already_archivo := true;
    v_archivado := true;
  ELSIF v_had_money THEN
    INSERT INTO public.archivo_fiscal (
      user_id,
      nombre_legal,
      apellido,
      nombre_comercial,
      nif_cif,
      tipo_proveedor,
      stripe_account_id,
      role,
      archivado_at,
      conservar_hasta,
      motivo
    ) VALUES (
      p_user_id,
      v_profile.nombre,
      v_profile.apellido,
      v_profile.nombre_comercial,
      v_profile.nif_cif,
      v_profile.tipo_proveedor,
      v_profile.stripe_account_id,
      v_profile.role,
      now(),
      ((now() AT TIME ZONE 'utc')::date + INTERVAL '7 years')::date,
      v_motivo
    )
    ON CONFLICT (user_id) DO NOTHING;
    v_archivado := true;
  END IF;

  -- Bookings: quitar PII embebida; conservar importes/fechas/estado/ids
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

  -- Consents: solo IP (no borrar filas de consentimiento)
  UPDATE public.user_consents
  SET ip_address = NULL
  WHERE user_id = p_user_id;

  -- Anuncios del proveedor: ocultar + scrub PII (no borrar filas con historial)
  UPDATE public.services
  SET
    disponible = false,
    titulo = '[anuncio eliminado]',
    descripcion = NULL,
    descripcion_anuncio = NULL,
    foto_url = NULL,
    fotos = '[]'::jsonb,
    location_zone = NULL,
    ciudad = NULL,
    oferta_titulo = NULL,
    oferta_descripcion = NULL,
    proveedor_emergencia = NULL
  WHERE proveedor_id = p_user_id;

  IF to_regclass('public.service_contact') IS NOT NULL THEN
    DELETE FROM public.service_contact sc
    USING public.services s
    WHERE sc.service_id = s.id
      AND s.proveedor_id = p_user_id;
  END IF;

  -- Perfil fantasma (NO borrar la fila)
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
    foto_url = NULL,
    necesidades = NULL,
    doc_dni_url = NULL,
    doc_antecedentes_url = NULL,
    doc_antecedentes_sexuales_url = NULL,
    doc_antecedentes_sexuales_emitido_at = NULL,
    codigo_referido = NULL,
    stripe_customer_id = NULL,
    stripe_account_id = NULL,
    nombre_comercial = NULL,
    nif_cif = NULL,
    tipo_proveedor = NULL,
    anos_experiencia = NULL,
    badge_respuesta = NULL,
    tiempo_respuesta_horas = NULL,
    premio_denegado_motivo = NULL,
    onboarding_started_at = NULL,
    referido_aplicado = false,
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

  RETURN jsonb_build_object(
    'ok', true,
    'user_id', p_user_id,
    'archivado', v_archivado,
    'archivo_ya_existia', v_already_archivo,
    'had_money', v_had_money,
    'motivo', v_motivo
  );
END;
$$;

COMMENT ON FUNCTION public.delete_account_anonymize(uuid, text) IS
  'RGPD: archiva mínimo fiscal si hubo dinero (incl. solo crédito / ledgers), anonimiza perfil/mensajes/reseñas/anuncios; borra huellas, cupos e IPs. No toca ledgers/cancelaciones/penalizaciones ni importes de bookings. Solo service_role.';

REVOKE ALL ON FUNCTION public.delete_account_anonymize(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_account_anonymize(uuid, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_account_anonymize(uuid, text) TO service_role;

-- Sin sobrecarga de 1 argumento
DROP FUNCTION IF EXISTS public.delete_account_anonymize(uuid);
