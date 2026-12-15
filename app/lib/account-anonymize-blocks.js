/**
 * Bloqueos compartidos para anonimizar cuenta (borrado usuario + job inactividad).
 * Sin server-only: testeable.
 */

import { isExcludedFromUserEmailSequences } from "@/app/lib/email-sequence-recipients";
import {
  REEMBOLSO_BLOQUEA_ESTADOS,
  getInactiveAnonymizeBlockReason,
} from "@/app/lib/retention-guards";

/** Mensajes claros (es) para el 409 del borrado de cuenta. */
export const ACCOUNT_DELETE_BLOCK_MESSAGES_ES = Object.freeze({
  deuda_pendiente:
    "Tienes un importe pendiente con Home&Heart. Contacta con soporte para regularizarlo antes de eliminar tu cuenta.",
  saldo_pendiente_transferir:
    "Tienes un saldo pendiente de transferir. Contacta con soporte antes de eliminar tu cuenta.",
  credito_disponible:
    "Tienes crédito disponible. Contacta con soporte antes de eliminar tu cuenta para no perderlo.",
  reembolso_pendiente:
    "Tienes un reembolso en curso. Podrás eliminar tu cuenta cuando termine.",
  incidencia_abierta:
    "Tienes una incidencia abierta. Podrás eliminar tu cuenta cuando se resuelva.",
  admin_or_internal:
    "Esta cuenta no puede eliminarse desde aquí. Contacta con soporte.",
});

/** Mensajes claros (en). */
export const ACCOUNT_DELETE_BLOCK_MESSAGES_EN = Object.freeze({
  deuda_pendiente:
    "You have an outstanding balance with Home&Heart. Contact support to settle it before deleting your account.",
  saldo_pendiente_transferir:
    "You have a pending payout balance. Contact support before deleting your account.",
  credito_disponible:
    "You have available credit. Contact support before deleting your account so you do not lose it.",
  reembolso_pendiente:
    "You have a refund in progress. You can delete your account once it finishes.",
  incidencia_abierta:
    "You have an open incident. You can delete your account once it is resolved.",
  admin_or_internal:
    "This account cannot be deleted here. Contact support.",
});

/**
 * @param {string|null|undefined} reason
 * @param {'es'|'en'|string} [lang]
 * @returns {string}
 */
export function messageForAccountDeleteBlock(reason, lang = "es") {
  const key = String(reason || "");
  const pack =
    String(lang).toLowerCase().startsWith("en")
      ? ACCOUNT_DELETE_BLOCK_MESSAGES_EN
      : ACCOUNT_DELETE_BLOCK_MESSAGES_ES;
  return (
    pack[key] ||
    ACCOUNT_DELETE_BLOCK_MESSAGES_ES[key] ||
    "No se puede eliminar la cuenta en este momento."
  );
}

/** Motivos que deben ofrecer enlace a soporte en la UI. */
export function accountDeleteBlockNeedsSupportLink(reason) {
  return (
    reason === "deuda_pendiente" ||
    reason === "credito_disponible" ||
    reason === "saldo_pendiente_transferir" ||
    reason === "admin_or_internal"
  );
}

/**
 * Misma consulta de flags que el job de inactividad.
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {string} userId
 * @param {string|null|undefined} [email]
 */
export async function loadAccountAnonymizeBlockFlags(admin, userId, email) {
  const isAdminOrInternal = isExcludedFromUserEmailSequences(userId, email);

  const { data: profile } = await admin
    .from("profiles")
    .select(
      "nombre, deuda_pendiente, saldo_pendiente_transferir, credito_disponible",
    )
    .eq("id", userId)
    .maybeSingle();

  const { data: refundAsCliente } = await admin
    .from("bookings")
    .select("id")
    .eq("cliente_id", userId)
    .in("reembolso_estado", [...REEMBOLSO_BLOQUEA_ESTADOS])
    .limit(1);
  let hasPendingOrFailedRefund = Boolean(refundAsCliente?.length);
  if (!hasPendingOrFailedRefund) {
    const { data: asProv } = await admin
      .from("bookings")
      .select("id, services!inner(proveedor_id)")
      .eq("services.proveedor_id", userId)
      .in("reembolso_estado", [...REEMBOLSO_BLOQUEA_ESTADOS])
      .limit(1);
    hasPendingOrFailedRefund = Boolean(asProv?.length);
  }

  const { data: incAsCliente } = await admin
    .from("bookings")
    .select("id")
    .eq("cliente_id", userId)
    .eq("estado", "incidencia")
    .limit(1);
  let hasOpenIncidencia = Boolean(incAsCliente?.length);
  if (!hasOpenIncidencia) {
    const { data: asProv } = await admin
      .from("bookings")
      .select("id, services!inner(proveedor_id)")
      .eq("estado", "incidencia")
      .eq("services.proveedor_id", userId)
      .limit(1);
    hasOpenIncidencia = Boolean(asProv?.length);
  }

  return {
    isAdminOrInternal,
    profile,
    deuda_pendiente: profile?.deuda_pendiente,
    saldo_pendiente_transferir: profile?.saldo_pendiente_transferir,
    credito_disponible: profile?.credito_disponible,
    hasPendingOrFailedRefund,
    hasOpenIncidencia,
  };
}

/**
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {string} userId
 * @param {string|null|undefined} [email]
 * @param {{ ignoreCredito?: boolean }} [opts]
 * @returns {Promise<string|null>}
 */
export async function resolveAccountAnonymizeBlockReason(
  admin,
  userId,
  email,
  opts = {},
) {
  const flags = await loadAccountAnonymizeBlockFlags(admin, userId, email);
  return getInactiveAnonymizeBlockReason(
    {
      isAdminOrInternal: flags.isAdminOrInternal,
      deuda_pendiente: flags.deuda_pendiente,
      saldo_pendiente_transferir: flags.saldo_pendiente_transferir,
      credito_disponible: flags.credito_disponible,
      hasPendingOrFailedRefund: flags.hasPendingOrFailedRefund,
      hasOpenIncidencia: flags.hasOpenIncidencia,
    },
    { ignoreCredito: opts.ignoreCredito === true },
  );
}

/**
 * Premios / crédito que el usuario perdería al borrar (aviso, no bloqueo duro).
 * @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {string} userId
 * @returns {Promise<{ credito: number, cupos: number, reservas_sin_comision: number }>}
 */
export async function loadAccountDeleteLossSummary(admin, userId) {
  const empty = { credito: 0, cupos: 0, reservas_sin_comision: 0 };
  if (!admin || !userId) return empty;

  const { data: profile } = await admin
    .from("profiles")
    .select(
      "credito_disponible, reservas_sin_comision_cliente, reservas_sin_comision_proveedor",
    )
    .eq("id", userId)
    .maybeSingle();

  const credito = Math.max(0, Number(profile?.credito_disponible) || 0);
  const reservas_sin_comision = Math.max(
    0,
    (Number(profile?.reservas_sin_comision_cliente) || 0) +
      (Number(profile?.reservas_sin_comision_proveedor) || 0),
  );

  const { count, error } = await admin
    .from("referido_cupos")
    .select("id", { count: "exact", head: true })
    .eq("referidor_id", userId)
    .eq("estado", "disponible");

  if (error) {
    console.error(
      "[account-anonymize-blocks] cupos loss:",
      error.message || error,
    );
  }

  return {
    credito,
    cupos: Math.max(0, Number(count) || 0),
    reservas_sin_comision,
  };
}

/**
 * @param {{ credito?: number, cupos?: number, reservas_sin_comision?: number } | null | undefined} loss
 */
export function accountDeleteHasLoss(loss) {
  return (
    Number(loss?.credito) > 0 ||
    Number(loss?.cupos) > 0 ||
    Number(loss?.reservas_sin_comision) > 0
  );
}

/**
 * @param {{ credito?: number, cupos?: number, reservas_sin_comision?: number } | null | undefined} loss
 * @param {{ confirm_loss?: boolean } | null | undefined} body
 */
export function shouldRequireConfirmLoss(loss, body) {
  return accountDeleteHasLoss(loss) && body?.confirm_loss !== true;
}
