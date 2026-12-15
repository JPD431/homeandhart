-- Conservación IP de aceptaciones (5 años tras cierre) + archivo de versiones legales.
-- Cambio mínimo en delete_account_anonymize: conservar IP y marcar conservar_hasta
-- en lugar de ip_address = NULL. Resto de la función idéntico a 20261215140100.

-- ---------------------------------------------------------------------------
-- A) user_consents.conservar_hasta
-- ---------------------------------------------------------------------------
ALTER TABLE public.user_consents
  ADD COLUMN IF NOT EXISTS conservar_hasta date NULL;

COMMENT ON COLUMN public.user_consents.conservar_hasta IS
  'Fecha (UTC) hasta la que se conserva la prueba de aceptación tras cierre de cuenta (+5 años). NULL = cuenta activa o sin plazo de purga.';

CREATE INDEX IF NOT EXISTS user_consents_conservar_hasta_idx
  ON public.user_consents (conservar_hasta)
  WHERE conservar_hasta IS NOT NULL;

-- ---------------------------------------------------------------------------
-- delete_account_anonymize — solo cambia el bloque de user_consents
-- ---------------------------------------------------------------------------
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

  -- Consents: conservar IP + marcar conservar_hasta = cierre UTC + 5 años
  -- (antes: SET ip_address = NULL). No borrar filas de consentimiento aquí.
  UPDATE public.user_consents
  SET conservar_hasta = ((now() AT TIME ZONE 'utc')::date + INTERVAL '5 years')::date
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
  'RGPD: archiva mínimo fiscal si hubo dinero (incl. solo crédito / ledgers), anonimiza perfil/mensajes/reseñas/anuncios; borra huellas y cupos; marca user_consents.conservar_hasta (+5 años) conservando IP. No toca ledgers/cancelaciones/penalizaciones ni importes de bookings. Solo service_role.';

REVOKE ALL ON FUNCTION public.delete_account_anonymize(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_account_anonymize(uuid, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_account_anonymize(uuid, text) TO service_role;

-- Sin sobrecarga de 1 argumento
DROP FUNCTION IF EXISTS public.delete_account_anonymize(uuid);

-- ---------------------------------------------------------------------------
-- C) legal_document_versions — copia del texto de cada versión publicada
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.legal_document_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_type text NOT NULL,
  language text NOT NULL,
  version text NOT NULL,
  body text NOT NULL,
  sha256 text NOT NULL,
  vigente_desde timestamptz NOT NULL DEFAULT now(),
  vigente_hasta timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT legal_document_versions_language_check
    CHECK (language IN ('es', 'en')),
  CONSTRAINT legal_document_versions_document_type_check
    CHECK (document_type IN (
      'terminos',
      'privacidad',
      'cancelaciones',
      'cookies',
      'aviso_legal'
    )),
  CONSTRAINT legal_document_versions_unique
    UNIQUE (document_type, language, version)
);

COMMENT ON TABLE public.legal_document_versions IS
  'Copia inmutable del texto de cada versión publicada de documentos legales (evidencia de qué aceptó el usuario). Solo service_role.';

CREATE INDEX IF NOT EXISTS legal_document_versions_vigente_idx
  ON public.legal_document_versions (document_type, language, vigente_desde DESC)
  WHERE vigente_hasta IS NULL;

ALTER TABLE public.legal_document_versions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.legal_document_versions FROM PUBLIC;
REVOKE ALL ON TABLE public.legal_document_versions FROM anon, authenticated;
GRANT ALL ON TABLE public.legal_document_versions TO service_role;
