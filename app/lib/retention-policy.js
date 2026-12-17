/**
 * Política de retención RGPD — plazos parametrizables.
 *
 * Plazos de RETENTION_PROPOSED alineados con la Política de privacidad
 * 2026-12 (§6, content/legal/2026-12/privacidad.es.md). No cambies la
 * política desde aquí: si hay discrepancia, ajusta el código.
 *
 * null = desactivado. Nunca aplicar a datos contables/consents/ledgers
 * (ver RETENTION_UNTOUCHABLE / assertRetentionSafe), salvo el scrub
 * documentado de textos de incidencia en bookings (solo columnas de texto).
 *
 * === CÓMO ACTIVAR (una sola fuente de verdad) ===
 * 1. Copiar valores de RETENTION_PROPOSED → RETENTION (o asignar
 *    `export const RETENTION = { ...RETENTION_PROPOSED }` y anular
 *    solo las claves que aún no quieras).
 * 2. GET /api/cron/retention?dry_run=true  (Authorization: Bearer CRON_SECRET)
 * 3. Revisar filas en retention_runs (affected, details.blocked_*, errors).
 * 4. GET /api/cron/retention?dry_run=false
 * 5. Opcional: schedule en vercel.json (NO en diario.js):
 *    { "path": "/api/cron/retention", "schedule": "0 4 * * 0" }
 *
 * NO activar hasta validar. Hoy todo permanece en null /
 * CONSERVACION_PURGA_ACTIVA = false.
 */

/** Tamaño de lote por job y ejecución. */
export const RETENTION_BATCH_SIZE = 500;

/**
 * Plazos propuestos (días), alineados con privacidad 2026-12 §6.
 * Documentación — NO se usan mientras RETENTION.* sea null.
 * @type {Readonly<Record<string, number>>}
 */
export const RETENTION_PROPOSED = Object.freeze({
  /** Mensajes: 12 meses desde la finalización de la Reserva (o fallback sin reserva). */
  MESSAGES_DAYS: 365,
  /** Notificaciones (leídas y no leídas): 6 meses. */
  NOTIFICATIONS_READ_DAYS: 180,
  NOTIFICATIONS_UNREAD_DAYS: 180,
  /** Denuncias/reports e incidencias de reserva (textos): 12 meses desde resolución. */
  REPORTS_RESOLVED_DAYS: 365,
  BOOKING_INCIDENCIA_TEXT_DAYS: 365,
  /** Cuentas inactivas: 24 meses sin actividad (+ gracia 14 días). */
  INACTIVE_ACCOUNT_DAYS: 730,
  /**
   * Correos enviados por la plataforma (email_logs): 6 meses.
   * Debe superar la gracia del aviso de inactividad (14 días);
   * el suelo operativo EMAIL_LOGS_MIN_DAYS es 30.
   */
  EMAIL_LOGS_DAYS: 180,
  STRIPE_ALERTS_DAYS: 365,
  FAVORITOS_DAYS: 730,
  REFERENCIAS_PENDING_DAYS: 180,
  SERVICE_PHOTOS_ORPHAN_DAYS: 365,
  /**
   * Activación del purge de archivo_fiscal (borra filas con
   * conservar_hasta < hoy). El valor numérico solo habilita el job;
   * la caducidad real está en la columna conservar_hasta (7 años).
   */
  ARCHIVO_FISCAL_DAYS: 2555,
});

/**
 * Plazos efectivos. Todo null = jobs skipped (seguro para lanzamiento).
 * @type {Record<string, number|null>}
 */
export const RETENTION = {
  MESSAGES_DAYS: null,
  NOTIFICATIONS_READ_DAYS: null,
  NOTIFICATIONS_UNREAD_DAYS: null,
  EMAIL_LOGS_DAYS: null,
  STRIPE_ALERTS_DAYS: null,
  REPORTS_RESOLVED_DAYS: null,
  BOOKING_INCIDENCIA_TEXT_DAYS: null,
  FAVORITOS_DAYS: null,
  REFERENCIAS_PENDING_DAYS: null,
  SERVICE_PHOTOS_ORPHAN_DAYS: null,
  INACTIVE_ACCOUNT_DAYS: null,
  ARCHIVO_FISCAL_DAYS: null,
};

/**
 * Kill-switch de las purgas de conservación (user_consents caducados +
 * huellas antifraude + cookies). false = dry run (solo cuentan); true = borran.
 * Activar solo tras revisar cifras en el resumen del cron diario.
 */
export const CONSERVACION_PURGA_ACTIVA = false;

/**
 * Tablas / ámbitos que la maquinaria NUNCA debe borrar ni anonimizar.
 * Salvaguarda en código (además de no tener jobs sobre ellas).
 *
 * EXCEPCIÓN documentada: app/lib/cron/conservacion-purga.js puede DELETE
 * filas de user_consents con conservar_hasta &lt; hoy. El job genérico de
 * retención (retention.js / assertRetentionSafe) sigue prohibiendo tocarlas.
 *
 * EXCEPCIÓN documentada: jobBookingIncidenciaTexts hace UPDATE solo de
 * comentario_problema y resolucion_nota (textos), sin borrar la reserva
 * ni importes.
 */
export const RETENTION_UNTOUCHABLE = Object.freeze([
  "bookings",
  "credito_debitos",
  "credito_abonos",
  "sin_comision_claims",
  "proveedor_penalizaciones",
  "cancelaciones",
  "user_consents",
  "bookings.importe_transferido",
  "bookings.pago_liberado_at",
  "bookings.payment_intent_id",
  "bookings.precio_total",
  "bookings.precio_base",
  "bookings.tasa_comision_cliente",
  "bookings.tasa_comision_proveedor",
]);

/** Tablas base que ningún job de retención genérico puede mutar. */
export const RETENTION_UNTOUCHABLE_TABLES = Object.freeze([
  "bookings",
  "credito_debitos",
  "credito_abonos",
  "sin_comision_claims",
  "proveedor_penalizaciones",
  "cancelaciones",
  "user_consents",
]);

/**
 * Días de gracia tras el email de aviso antes de anonimizar+ban
 * una cuenta inactiva (operativo; no es plazo legal de retención).
 */
export const INACTIVE_WARNING_GRACE_DAYS = 14;

/**
 * Suelo mínimo para EMAIL_LOGS_DAYS: no puede borrar la marca de aviso
 * de inactividad antes de completar la gracia (14d) → mínimo 30.
 * El plazo alineado con la política es 180 (6 meses).
 */
export const EMAIL_LOGS_MIN_DAYS = 30;

/** Meses que una incidencia resuelta sigue protegiendo el chat. */
export const MESSAGE_INCIDENCIA_PROTECT_MONTHS = 12;

/**
 * @param {unknown} days
 * @param {string} name
 * @returns {number|null} días válidos (>0) o null si desactivado/inválido
 */
export function resolveRetentionDays(days, name = "RETENTION") {
  if (days == null) return null;
  const n = Number(days);
  if (!Number.isFinite(n) || n <= 0) {
    console.warn(
      `[retention] ${name}=${JSON.stringify(days)} inválido (≤0 o no numérico) → tratado como desactivado`,
    );
    return null;
  }
  return Math.floor(n);
}

/**
 * Plazo efectivo de email_logs: aplica suelo mínimo (30).
 * @param {unknown} configured
 * @returns {number|null}
 */
export function effectiveEmailLogsDays(configured = RETENTION.EMAIL_LOGS_DAYS) {
  const days = resolveRetentionDays(configured, "EMAIL_LOGS_DAYS");
  if (days == null) return null;
  return Math.max(days, EMAIL_LOGS_MIN_DAYS);
}

/**
 * @param {number} days
 * @returns {string} ISO cutoff
 */
export function cutoffIsoFromDays(days) {
  const ms = days * 24 * 60 * 60 * 1000;
  return new Date(Date.now() - ms).toISOString();
}

/**
 * Comprueba que un job no declare mutación sobre tablas intocables.
 * @param {string[]} tablesTouched — tablas que el job va a DELETE/UPDATE
 */
export function assertRetentionSafe(tablesTouched = []) {
  const forbidden = new Set(RETENTION_UNTOUCHABLE_TABLES);
  for (const t of tablesTouched) {
    const base = String(t).split(".")[0];
    if (forbidden.has(base)) {
      throw new Error(
        `[retention] SALVAGUARDA: intento de tocar tabla intocable «${base}»`,
      );
    }
  }
}
