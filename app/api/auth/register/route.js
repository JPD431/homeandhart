import { createClient as createServiceClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { getClientIp } from "@/app/lib/rate-limit";
import { MIN_PASSWORD_LENGTH } from "@/app/lib/password-policy";
import {
  buildSignupConsentMetadata,
  normalizeRegistrationConsents,
  validateProviderRegistration,
  validateRequiredRegistrationConsents,
} from "@/app/lib/registration-consents";
import { recordLegalConsent } from "@/app/lib/record-legal-consent";

function getAnonAuthClient() {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    return null;
  }
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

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
 * POST /api/auth/register
 * Alta con validación de casillas obligatorias e IP de servidor (x-forwarded-for).
 */
export async function POST(request) {
  let body = {};
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "JSON inválido" }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const nombre = typeof body.nombre === "string" ? body.nombre.trim() : "";
  const apellido = typeof body.apellido === "string" ? body.apellido.trim() : "";
  const role = body.role === "proveedor" ? "proveedor" : "cliente";
  const codigoTrim =
    typeof body.codigo_referido === "string" ? body.codigo_referido.trim() : "";
  const emailRedirectTo =
    typeof body.emailRedirectTo === "string" ? body.emailRedirectTo.trim() : "";

  if (!email || !password || !nombre) {
    return Response.json(
      { error: "Faltan datos obligatorios del registro." },
      { status: 400 },
    );
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    return Response.json(
      {
        error: `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`,
      },
      { status: 400 },
    );
  }

  const consents = normalizeRegistrationConsents(body);
  const validation = validateRequiredRegistrationConsents(consents);
  if (!validation.ok) {
    return Response.json(
      { error: validation.error, missing: validation.missing },
      { status: 400 },
    );
  }

  const providerValidation = validateProviderRegistration({
    role,
    tipo_proveedor: body.tipo_proveedor,
    nif_cif: body.nif_cif,
    veracidad_normativa: consents.veracidad_normativa,
    stripe_connect: consents.stripe_connect,
    responsabilidad_fiscal: consents.responsabilidad_fiscal,
  });
  if (!providerValidation.ok) {
    return Response.json(
      {
        error: providerValidation.error,
        missing: providerValidation.missing,
      },
      { status: 400 },
    );
  }

  // IP solo desde cabeceras del request (nunca del body del navegador).
  const consentIp = getClientIp(request);

  const authClient = getAnonAuthClient();
  if (!authClient) {
    return Response.json(
      { error: "Configuración incompleta del servidor." },
      { status: 500 },
    );
  }

  const { data, error: signUpError } = await authClient.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: emailRedirectTo || undefined,
      data: {
        nombre,
        apellido,
        role,
        codigo_referido: codigoTrim || null,
        ...buildSignupConsentMetadata(consents, consentIp, {
          role,
          tipo_proveedor: providerValidation.tipo_proveedor,
          nif_cif: providerValidation.nif_cif,
        }),
      },
    },
  });

  if (signUpError) {
    return Response.json(
      {
        error: signUpError.message || "No se pudo crear la cuenta.",
        code: signUpError.code || null,
      },
      { status: 400 },
    );
  }

  // Si hay sesión (auto-confirm), refuerza profiles + histórico con la misma IP.
  if (data.session?.access_token && data.user?.id) {
    try {
      const cookieClient = await createClient();
      await cookieClient.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      });
    } catch {
      /* el cliente también puede setSession */
    }

    const admin = getAdmin();
    if (admin) {
      try {
        await recordLegalConsent(admin, data.user.id, {
          source: "registro",
          ipAddress: consentIp,
          consents,
          role,
          tipo_proveedor: providerValidation.tipo_proveedor,
          nif_cif: providerValidation.nif_cif,
        });
      } catch (err) {
        console.error("[register] recordLegalConsent:", err?.message || err);
      }
    }
  }

  return Response.json({
    success: true,
    user: data.user
      ? {
          id: data.user.id,
          email: data.user.email,
          email_confirmed_at: data.user.email_confirmed_at ?? null,
        }
      : null,
    session: data.session
      ? {
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
        }
      : null,
    needs_email_confirmation: Boolean(
      data.user && !data.user.email_confirmed_at && !data.session,
    ),
  });
}
