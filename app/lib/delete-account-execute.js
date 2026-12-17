import "server-only";

import {
  messageForAccountDeleteBlock,
  resolveAccountAnonymizeBlockReason,
} from "@/app/lib/account-anonymize-blocks";
import { resolveOpenAccountDeletionRequestsOnAccountClosed } from "@/app/lib/account-deletion-requests";
import { countActiveBookingsBlockingDelete } from "@/app/lib/delete-account-active-bookings";
import { deleteUserSensitiveStorage } from "@/app/lib/delete-account-storage";
import { deleteSaludCuidadoForCliente } from "@/app/lib/salud-cuidado";

/**
 * Tras cierre OK: marca solicitudes abiertas como resuelta.
 * Nunca propaga errores (el cierre ya terminó bien).
 */
async function markDeletionRequestsResolvedAfterSuccess(supabaseAdmin, userId) {
  try {
    await resolveOpenAccountDeletionRequestsOnAccountClosed(
      supabaseAdmin,
      userId,
    );
  } catch (err) {
    console.error(
      "[delete-account-execute] account_deletion_requests resolve:",
      err?.message || err,
    );
  }
}

/** ~100 años — sintaxis documentada en @supabase/auth-js Admin API. */
export const ACCOUNT_BAN_DURATION = "876000h";

export function anonymizedAuthEmail(userId) {
  return `deleted-${userId}@deleted.invalid`;
}

/**
 * Flujo compartido: storage → RPC anonimizar → ban + scrub email.
 * NO llama deleteUser (CASCADE destruiría el perfil/historial).
 *
 * @param {import("@supabase/supabase-js").SupabaseClient} supabaseAdmin
 * @param {string} userId
 * @param {{
 *   accessToken?: string|null,
 *   motivo?: 'borrado_usuario'|'inactividad',
 *   email?: string|null,
 *   lang?: string|null,
 *   skipFinancialBlocks?: boolean,
 *   ignoreCredito?: boolean,
 * }} [opts]
 * @returns {Promise<{
 *   ok: boolean,
 *   code?: string,
 *   reason?: string,
 *   error?: string,
 *   anonymized?: boolean,
 *   auth_banned?: boolean,
 *   auth_email_scrubbed?: boolean,
 *   detail?: string,
 *   rpc?: unknown,
 * }>}
 */
export async function executeAccountAnonymizationAndBan(
  supabaseAdmin,
  userId,
  opts = {},
) {
  if (!supabaseAdmin || !userId) {
    return { ok: false, code: "invalid_args", error: "Faltan admin o userId" };
  }

  let activeCount = 0;
  try {
    activeCount = await countActiveBookingsBlockingDelete(
      supabaseAdmin,
      userId,
    );
  } catch (err) {
    console.error(
      "[delete-account-execute] active bookings:",
      err?.message || err,
    );
    return {
      ok: false,
      code: "active_bookings_check_failed",
      error: "No se pudo verificar reservas activas.",
    };
  }

  if (activeCount > 0) {
    return {
      ok: false,
      code: "active_bookings",
      error: `Reservas activas (${activeCount}); no se anonimiza.`,
    };
  }

  // Mismos bloqueos que el job de inactividad (antes de storage/BD/auth).
  // El job ya filtra con resolve antes de llamar; skipFinancialBlocks evita doble check.
  if (opts.skipFinancialBlocks !== true) {
    try {
      const blockReason = await resolveAccountAnonymizeBlockReason(
        supabaseAdmin,
        userId,
        opts.email ?? null,
        { ignoreCredito: opts.ignoreCredito === true },
      );
      if (blockReason) {
        return {
          ok: false,
          code: "account_blocked",
          reason: blockReason,
          error: messageForAccountDeleteBlock(blockReason, opts.lang || "es"),
        };
      }
    } catch (err) {
      console.error(
        "[delete-account-execute] block flags:",
        err?.message || err,
      );
      return {
        ok: false,
        code: "account_block_check_failed",
        error: "No se pudo verificar si la cuenta puede eliminarse.",
      };
    }
  }

  const { data: profile, error: profileErr } = await supabaseAdmin
    .from("profiles")
    .select(
      "doc_dni_url, doc_antecedentes_url, doc_antecedentes_sexuales_url, doc_antecedentes_sexuales_emitido_at, foto_perfil, nombre",
    )
    .eq("id", userId)
    .maybeSingle();

  if (profileErr) {
    return {
      ok: false,
      code: "profile_load_failed",
      error: profileErr.message,
    };
  }

  // Ya anonimizado (re-ejecución idempotente)
  if (profile?.nombre === "Usuario eliminado") {
    const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(
      userId,
    );
    const email = authUser?.user?.email || "";
    if (email.startsWith("deleted-") || authUser?.user?.banned_until) {
      await markDeletionRequestsResolvedAfterSuccess(supabaseAdmin, userId);
      return {
        ok: true,
        anonymized: true,
        auth_banned: true,
        auth_email_scrubbed: email.startsWith("deleted-"),
        code: "already_done",
      };
    }
  }

  try {
    await deleteUserSensitiveStorage(supabaseAdmin, profile || {}, userId);
  } catch (storageErr) {
    console.error(
      "[delete-account-execute] STORAGE ABORT:",
      storageErr?.message || storageErr,
    );
    return {
      ok: false,
      code: "storage_delete_failed",
      error: storageErr?.message || "Error borrando storage",
    };
  }

  // Datos de salud/cuidado del cliente: borrar SIEMPRE antes de la RPC.
  try {
    const saludDel = await deleteSaludCuidadoForCliente(supabaseAdmin, userId);
    if (!saludDel.ok) {
      console.error(
        "[delete-account-execute] SALUD ABORT:",
        saludDel.error,
      );
      return {
        ok: false,
        code: "salud_cuidado_delete_failed",
        error: saludDel.error || "Error borrando datos de cuidado",
      };
    }
  } catch (saludErr) {
    console.error(
      "[delete-account-execute] SALUD ABORT:",
      saludErr?.message || saludErr,
    );
    return {
      ok: false,
      code: "salud_cuidado_delete_failed",
      error: saludErr?.message || "Error borrando datos de cuidado",
    };
  }

  const motivo =
    opts.motivo === "inactividad" ? "inactividad" : "borrado_usuario";

  const { data: rpcData, error: rpcError } = await supabaseAdmin.rpc(
    "delete_account_anonymize",
    { p_user_id: userId, p_motivo: motivo },
  );

  if (rpcError) {
    console.error("[delete-account-execute] RPC:", rpcError.message);
    const isActive =
      rpcError.message?.includes("active_bookings") ||
      rpcError.code === "23514";
    return {
      ok: false,
      code: isActive ? "active_bookings" : "anonymize_failed",
      error: rpcError.message,
      anonymized: false,
    };
  }

  const scrubEmail = anonymizedAuthEmail(userId);
  const { error: banError } = await supabaseAdmin.auth.admin.updateUserById(
    userId,
    { ban_duration: ACCOUNT_BAN_DURATION },
  );

  if (banError) {
    console.error(
      "[delete-account-execute] ban FAIL (BD ya anonimizada):",
      banError.message,
    );
    return {
      ok: false,
      code: "auth_ban_failed",
      error: banError.message,
      anonymized: true,
      detail: banError.message,
      rpc: rpcData ?? null,
    };
  }

  const { error: scrubError } = await supabaseAdmin.auth.admin.updateUserById(
    userId,
    {
      email: scrubEmail,
      phone: "",
      user_metadata: {
        nombre: "Usuario eliminado",
        apellido: "",
        deleted: true,
        deleted_at: new Date().toISOString(),
      },
    },
  );
  if (scrubError) {
    console.error(
      "[delete-account-execute] scrub FAIL (ban OK):",
      scrubError.message,
    );
  }

  const jwt = opts.accessToken;
  if (jwt) {
    try {
      const { error: signOutError } = await supabaseAdmin.auth.admin.signOut(
        jwt,
        "global",
      );
      if (signOutError) {
        console.error(
          "[delete-account-execute] signOut:",
          signOutError.message,
        );
      }
    } catch (e) {
      console.error("[delete-account-execute] signOut excepción:", e?.message || e);
    }
  }

  await markDeletionRequestsResolvedAfterSuccess(supabaseAdmin, userId);

  return {
    ok: true,
    anonymized: true,
    auth_banned: true,
    auth_email_scrubbed: !scrubError,
    rpc: rpcData ?? null,
  };
}
