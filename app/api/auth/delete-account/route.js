import { createClient as createServiceClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import {
  loadAccountDeleteLossSummary,
  messageForAccountDeleteBlock,
  resolveAccountAnonymizeBlockReason,
  shouldRequireConfirmLoss,
} from "@/app/lib/account-anonymize-blocks";
import {
  messageForRegisteredDeletionRequest,
  registerAccountDeletionRequest,
} from "@/app/lib/account-deletion-requests";
import { countActiveBookingsBlockingDelete } from "@/app/lib/delete-account-active-bookings";
import { executeAccountAnonymizationAndBan } from "@/app/lib/delete-account-execute";

function getAdmin() {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    return null;
  }
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

/**
 * Registra la solicitud de cierre (sin duplicar) y construye el 409.
 * @param {import("@supabase/supabase-js").SupabaseClient} supabaseAdmin
 * @param {{
 *   userId: string,
 *   email?: string|null,
 *   code: "account_blocked"|"active_bookings",
 *   reason: string,
 *   lang?: string,
 * }} opts
 */
async function blockedDeletionResponse(supabaseAdmin, opts) {
  let requestRegistered = false;
  let requestId = null;
  try {
    const reg = await registerAccountDeletionRequest(supabaseAdmin, {
      userId: opts.userId,
      blockReason: opts.reason,
      email: opts.email || null,
    });
    requestRegistered = true;
    requestId = reg.id;
  } catch (err) {
    console.error(
      "[delete-account] register deletion request:",
      err?.message || err,
    );
  }

  const lang = opts.lang || "es";
  const base =
    opts.code === "active_bookings"
      ? lang === "en"
        ? "You have active bookings. Complete or cancel them before deleting your account."
        : "Tienes reservas activas. Complétalas o cancélalas antes de eliminar tu cuenta."
      : messageForAccountDeleteBlock(opts.reason, lang);

  const registeredMsg = messageForRegisteredDeletionRequest(lang);

  return Response.json(
    {
      code: opts.code,
      reason: opts.reason,
      request_registered: requestRegistered,
      request_id: requestId,
      error: requestRegistered ? `${base} ${registeredMsg}` : base,
    },
    { status: 409 },
  );
}

/**
 * Borrado RGPD de la cuenta del usuario autenticado.
 * Orden: verificar bloqueo → aviso de pérdida (crédito/premios) → storage →
 * anonimizar BD (RPC) → ban + scrub auth
 * (SIN deleteUser: profiles_id_fkey es ON DELETE CASCADE y destruiría el historial).
 * Body: { confirm: true, confirm_loss?: true, lang?: "es"|"en" }
 */
export async function POST(request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return Response.json({ error: "No autenticado" }, { status: 401 });
    }

    let body = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    const lang = String(body?.lang || "es")
      .toLowerCase()
      .startsWith("en")
      ? "en"
      : "es";

    if (body?.confirm !== true) {
      return Response.json(
        {
          error:
            "Confirmación requerida. Debes confirmar explícitamente la eliminación de la cuenta.",
          code: "confirm_required",
        },
        { status: 400 },
      );
    }

    const supabaseAdmin = getAdmin();
    if (!supabaseAdmin) {
      return Response.json(
        { error: "Configuración incompleta del servidor." },
        { status: 500 },
      );
    }

    let blockReason = null;
    try {
      blockReason = await resolveAccountAnonymizeBlockReason(
        supabaseAdmin,
        user.id,
        user.email || null,
        { ignoreCredito: true },
      );
    } catch (err) {
      console.error(
        "[delete-account] block flags:",
        err?.message || err,
      );
      return Response.json(
        {
          error: "No se pudo verificar si la cuenta puede eliminarse.",
          code: "account_block_check_failed",
        },
        { status: 500 },
      );
    }

    if (blockReason) {
      return blockedDeletionResponse(supabaseAdmin, {
        userId: user.id,
        email: user.email || null,
        code: "account_blocked",
        reason: blockReason,
        lang,
      });
    }

    let activeCount = 0;
    try {
      activeCount = await countActiveBookingsBlockingDelete(
        supabaseAdmin,
        user.id,
      );
    } catch (err) {
      console.error(
        "[delete-account] active bookings:",
        err?.message || err,
      );
      return Response.json(
        {
          error: "No se pudo verificar reservas activas.",
          code: "active_bookings_check_failed",
        },
        { status: 500 },
      );
    }

    if (activeCount > 0) {
      return blockedDeletionResponse(supabaseAdmin, {
        userId: user.id,
        email: user.email || null,
        code: "active_bookings",
        reason: "active_bookings",
        lang,
      });
    }

    let loss = { credito: 0, cupos: 0, reservas_sin_comision: 0 };
    try {
      loss = await loadAccountDeleteLossSummary(supabaseAdmin, user.id);
    } catch (err) {
      console.error("[delete-account] loss summary:", err?.message || err);
      return Response.json(
        {
          error: "No se pudo verificar el crédito y premios de la cuenta.",
          code: "loss_check_failed",
        },
        { status: 500 },
      );
    }

    if (shouldRequireConfirmLoss(loss, body)) {
      return Response.json(
        {
          code: "confirm_loss_required",
          loss: {
            credito: loss.credito,
            cupos: loss.cupos,
            reservas_sin_comision: loss.reservas_sin_comision,
          },
        },
        { status: 409 },
      );
    }

    const {
      data: { session },
    } = await supabase.auth.getSession();

    const result = await executeAccountAnonymizationAndBan(
      supabaseAdmin,
      user.id,
      {
        accessToken: session?.access_token || null,
        email: user.email || null,
        ignoreCredito: true,
      },
    );

    if (!result.ok) {
      if (result.code === "active_bookings") {
        return blockedDeletionResponse(supabaseAdmin, {
          userId: user.id,
          email: user.email || null,
          code: "active_bookings",
          reason: "active_bookings",
          lang,
        });
      }
      if (result.code === "account_blocked") {
        return blockedDeletionResponse(supabaseAdmin, {
          userId: user.id,
          email: user.email || null,
          code: "account_blocked",
          reason: result.reason || "unknown",
          lang,
        });
      }
      if (result.code === "auth_ban_failed") {
        return Response.json(
          {
            error:
              "Tus datos personales se han anonimizado, pero no se pudo deshabilitar el acceso de autenticación. Contacta con soporte.",
            code: "auth_ban_failed",
            anonymized: true,
            detail: result.detail || result.error,
            rpc: result.rpc ?? null,
          },
          { status: 500 },
        );
      }
      if (result.code === "storage_delete_failed") {
        return Response.json(
          {
            error:
              result.error ||
              "No se pudieron borrar tus documentos del almacenamiento. La cuenta no se ha eliminado.",
            code: "storage_delete_failed",
          },
          { status: 500 },
        );
      }
      if (result.code === "anonymize_failed") {
        return Response.json(
          {
            error:
              "No se pudo anonimizar tu cuenta en la base de datos. No se ha eliminado el acceso. Inténtalo de nuevo.",
            code: "anonymize_failed",
            detail: result.error,
          },
          { status: 500 },
        );
      }
      return Response.json(
        {
          error: result.error || "Error al eliminar la cuenta.",
          code: result.code || "delete_failed",
        },
        { status: 500 },
      );
    }

    return Response.json({
      success: true,
      anonymized: true,
      auth_banned: true,
      auth_email_scrubbed: result.auth_email_scrubbed !== false,
      message:
        "Tu cuenta ha sido eliminada. Tus datos personales se han borrado y ya no podrás acceder.",
    });
  } catch (error) {
    console.error("[delete-account] unexpected:", error?.message || error);
    return Response.json(
      { error: error.message || "Error interno" },
      { status: 500 },
    );
  }
}
