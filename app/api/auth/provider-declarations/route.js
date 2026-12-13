import { createClient as createServiceClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { getClientIp } from "@/app/lib/rate-limit";
import {
  buildProviderDeclarationConsentRows,
  validateProviderDeclarations,
} from "@/app/lib/provider-declarations";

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
 * POST /api/auth/provider-declarations
 * Guarda tipo_proveedor / nif_cif y las 3 declaraciones (user_consents + IP).
 * source = 'api' (CHECK actual: registro | reaceptacion | api).
 */
export async function POST(request) {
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
    return Response.json({ error: "JSON inválido" }, { status: 400 });
  }

  const validated = validateProviderDeclarations(body);
  if (!validated.ok) {
    return Response.json(
      { error: validated.error, missing: validated.missing },
      { status: 400 },
    );
  }

  const admin = getAdmin();
  if (!admin) {
    return Response.json(
      { error: "Configuración incompleta del servidor." },
      { status: 500 },
    );
  }

  const consentIp = getClientIp(request);
  const now = new Date().toISOString();

  const { error: profileError } = await admin
    .from("profiles")
    .update({
      tipo_proveedor: validated.tipo_proveedor,
      nif_cif: validated.nif_cif,
      nombre_comercial: validated.nombre_comercial,
    })
    .eq("id", user.id);

  if (profileError) {
    return Response.json(
      { error: profileError.message || "No se pudo guardar el perfil." },
      { status: 500 },
    );
  }

  const rows = buildProviderDeclarationConsentRows(user.id, validated, {
    source: "api",
    ipAddress: consentIp,
    acceptedAt: now,
  });

  const { error: consentsError } = await admin.from("user_consents").insert(rows);
  if (consentsError) {
    return Response.json(
      {
        error:
          consentsError.message ||
          "No se pudo guardar las declaraciones de proveedor.",
      },
      { status: 500 },
    );
  }

  return Response.json({
    success: true,
    tipo_proveedor: validated.tipo_proveedor,
    nif_cif: validated.nif_cif,
    nombre_comercial: validated.nombre_comercial,
  });
}
