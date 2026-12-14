import "server-only";

export const REFERIDO_CUPO_MESES = 6;
export const REFERIDO_CUPO_AVISO_DIAS = 30;

/**
 * @param {Date|number|string} [from]
 * @returns {Date}
 */
export function caducaAtDesde(from = Date.now()) {
  const d = new Date(from);
  d.setUTCMonth(d.getUTCMonth() + REFERIDO_CUPO_MESES);
  return d;
}

/**
 * Concede +1 cupo sin comisión + fila ledger (atómico vía RPC).
 * @param {import("@supabase/supabase-js").SupabaseClient} supabaseAdmin
 * @param {{
 *   referidorId: string,
 *   tipo: 'cliente'|'proveedor'|'descuento_alojamiento',
 *   logId?: string|null,
 *   concedidoAt?: string|Date|null,
 *   origen?: 'referido'|'bienvenida',
 * }} opts
 */
export async function grantReferidoCupo(supabaseAdmin, opts) {
  const referidorId = opts?.referidorId;
  const tipo = opts?.tipo;
  if (
    !referidorId ||
    (tipo !== "cliente" &&
      tipo !== "proveedor" &&
      tipo !== "descuento_alojamiento")
  ) {
    throw new Error("grantReferidoCupo: parámetros inválidos");
  }

  const concedidoAt = opts.concedidoAt
    ? new Date(opts.concedidoAt).toISOString()
    : new Date().toISOString();

  const payload = {
    p_referidor_id: referidorId,
    p_tipo: tipo,
    p_log_id: opts.logId ?? null,
    p_concedido_at: concedidoAt,
  };
  if (opts.origen === "bienvenida" || opts.origen === "referido") {
    payload.p_origen = opts.origen;
  }

  const { data, error } = await supabaseAdmin.rpc("grant_referido_cupo", payload);

  if (error) {
    throw new Error(error.message || "Error concediendo cupo de referido");
  }
  return data;
}

/**
 * Marca FIFO un cupo disponible como usado (no-op si solo hay cupos de bienvenida).
 * @param {import("@supabase/supabase-js").SupabaseClient} supabaseAdmin
 */
export async function consumeReferidoCupoFifo(
  supabaseAdmin,
  referidorId,
  tipo,
  { bookingId = null, claimKey = null } = {},
) {
  if (
    !referidorId ||
    (tipo !== "cliente" &&
      tipo !== "proveedor" &&
      tipo !== "descuento_alojamiento")
  ) {
    return null;
  }

  const { data, error } = await supabaseAdmin.rpc("consume_referido_cupo_fifo", {
    p_referidor_id: referidorId,
    p_tipo: tipo,
    p_booking_id: bookingId || null,
    p_claim_key: claimKey || null,
  });

  if (error) {
    throw new Error(error.message || "Error consumiendo cupo de referido");
  }
  return data || null;
}

/**
 * @returns {Promise<'reopened'|'expired'|'not_found'>}
 */
export async function restoreReferidoCupoOnCancel(
  supabaseAdmin,
  { bookingId = null, claimKey = null } = {},
) {
  const { data, error } = await supabaseAdmin.rpc(
    "restore_referido_cupo_on_cancel",
    {
      p_booking_id: bookingId || null,
      p_claim_key: claimKey || null,
    },
  );

  if (error) {
    throw new Error(error.message || "Error restaurando cupo de referido");
  }
  return data || "not_found";
}

export async function expireReferidoCupo(supabaseAdmin, cupoId) {
  if (!cupoId) return false;
  const { data, error } = await supabaseAdmin.rpc("expire_referido_cupo", {
    p_cupo_id: cupoId,
  });
  if (error) {
    throw new Error(error.message || "Error caducando cupo de referido");
  }
  return data === true;
}

/**
 * Próxima caduca_at de cupos disponibles del referidor (para UI).
 */
export async function loadProximaCaducidadReferidoCupo(
  supabaseAdmin,
  referidorId,
  tipo = null,
) {
  if (!referidorId) return null;
  let q = supabaseAdmin
    .from("referido_cupos")
    .select("caduca_at")
    .eq("referidor_id", referidorId)
    .eq("estado", "disponible")
    .gt("caduca_at", new Date().toISOString())
    .order("caduca_at", { ascending: true })
    .limit(1);
  if (tipo === "cliente" || tipo === "proveedor") {
    q = q.eq("tipo", tipo);
  }
  const { data, error } = await q.maybeSingle();
  if (error) {
    console.error("[referido-cupos] proxima caducidad:", error.message);
    return null;
  }
  return data?.caduca_at || null;
}
