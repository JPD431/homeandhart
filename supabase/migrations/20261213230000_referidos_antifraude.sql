-- Antifraude referidos: huellas de tarjeta + resultado 'retenido' + resolución admin.
-- Solo escribe el servidor con service role; no GRANT a authenticated.

-- ---------------------------------------------------------------------------
-- Huellas de tarjeta (Stripe charge.payment_method_details.card.fingerprint)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_card_fingerprints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  fingerprint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_card_fingerprints_user_fp_unique UNIQUE (user_id, fingerprint)
);

CREATE INDEX IF NOT EXISTS user_card_fingerprints_fingerprint_idx
  ON public.user_card_fingerprints (fingerprint);

COMMENT ON TABLE public.user_card_fingerprints IS
  'Huellas de tarjeta Stripe por usuario (antifraude referidos). Solo service role. Se borran con el perfil (CASCADE) y en delete_account_anonymize.';

ALTER TABLE public.user_card_fingerprints ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- referidos_premios_log: retenido + señales + resolución manual
-- ---------------------------------------------------------------------------
ALTER TABLE public.referidos_premios_log
  DROP CONSTRAINT IF EXISTS referidos_premios_log_resultado_check;

ALTER TABLE public.referidos_premios_log
  ADD CONSTRAINT referidos_premios_log_resultado_check
  CHECK (resultado IN ('concedido', 'denegado', 'retenido'));

ALTER TABLE public.referidos_premios_log
  ADD COLUMN IF NOT EXISTS senales jsonb,
  ADD COLUMN IF NOT EXISTS resuelto_por uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS resuelto_at timestamptz,
  ADD COLUMN IF NOT EXISTS resolucion text;

ALTER TABLE public.referidos_premios_log
  DROP CONSTRAINT IF EXISTS referidos_premios_log_resolucion_check;

ALTER TABLE public.referidos_premios_log
  ADD CONSTRAINT referidos_premios_log_resolucion_check
  CHECK (
    resolucion IS NULL
    OR resolucion IN ('concedido', 'denegado')
  );

CREATE INDEX IF NOT EXISTS referidos_premios_log_retenidos_pendientes_idx
  ON public.referidos_premios_log (created_at DESC)
  WHERE resultado = 'retenido' AND resuelto_at IS NULL;

COMMENT ON COLUMN public.referidos_premios_log.senales IS
  'Señales antifraude detectadas (p. ej. ["card_fingerprint"] o ["registro_ip"]). Solo service role.';
COMMENT ON COLUMN public.referidos_premios_log.resuelto_por IS
  'Admin que resolvió un premio retenido.';
COMMENT ON COLUMN public.referidos_premios_log.resuelto_at IS
  'Cuándo se resolvió el premio retenido.';
COMMENT ON COLUMN public.referidos_premios_log.resolucion IS
  'concedido | denegado tras revisión manual (solo si estaba retenido).';

-- ---------------------------------------------------------------------------
-- delete_account: borrar huellas y limpiar IPs de consentimientos
-- (el perfil no se borra; CASCADE no basta)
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

  -- Antifraude referidos: borrar huellas e IPs de registro
  DELETE FROM public.user_card_fingerprints WHERE user_id = p_user_id;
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
    documentos_completos = false,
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
  'RGPD: anonimiza perfil/mensajes/reseñas/reservas; borra huellas de tarjeta e IPs de consentimientos. Solo service_role.';

REVOKE ALL ON FUNCTION public.delete_account_anonymize(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_account_anonymize(uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_account_anonymize(uuid) TO service_role;
