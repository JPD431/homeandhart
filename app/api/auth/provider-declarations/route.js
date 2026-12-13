import { createClient as createServiceClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { getClientIp } from "@/app/lib/rate-limit";
import {
  ALL_PROVIDER_DECLARATION_TYPES,
  VERTICAL_DECLARATION_TYPE_LIST,
  buildProviderDeclarationConsentRows,
  getMissingVerticalDeclarationTypes,
  loadAcceptedProviderDeclarationTypes,
  normalizeProviderVerticals,
  profileNeedsProviderDeclarations,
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
 * GET /api/auth/provider-declarations
 * Devuelve document_types de declaraciones de proveedor ya aceptados.
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return Response.json({ error: "No autenticado" }, { status: 401 });
  }

  const admin = getAdmin();
  if (!admin) {
    return Response.json(
      { error: "Configuración incompleta del servidor." },
      { status: 500 },
    );
  }

  const accepted = await loadAcceptedProviderDeclarationTypes(admin, user.id);
  return Response.json({
    accepted,
    types: ALL_PROVIDER_DECLARATION_TYPES,
  });
}

/**
 * POST /api/auth/provider-declarations
 * Guarda tipo_proveedor / nif_cif (si aplica) y declaraciones (user_consents + IP).
 * Body opcional:
 *   verticales: string[]
 *   required_vertical_types: string[]
 *   skip_profile_fields: boolean  (solo casillas verticales pendientes)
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

  const admin = getAdmin();
  if (!admin) {
    return Response.json(
      { error: "Configuración incompleta del servidor." },
      { status: 500 },
    );
  }

  const alreadyAccepted = await loadAcceptedProviderDeclarationTypes(
    admin,
    user.id,
  );

  const verticales = normalizeProviderVerticals(body.verticales);
  const requiredFromBody = Array.isArray(body.required_vertical_types)
    ? body.required_vertical_types.filter((t) =>
        VERTICAL_DECLARATION_TYPE_LIST.includes(t),
      )
    : null;
  const requiredVerticalTypes =
    requiredFromBody ??
    getMissingVerticalDeclarationTypes(verticales, alreadyAccepted);

  const { data: perfil } = await admin
    .from("profiles")
    .select("tipo_proveedor, nif_cif")
    .eq("id", user.id)
    .maybeSingle();

  const skipProfileFields =
    body.skip_profile_fields === true ||
    (!profileNeedsProviderDeclarations(perfil) &&
      requiredVerticalTypes.length > 0 &&
      body.tipo_proveedor == null);

  const validated = validateProviderDeclarations(body, {
    requiredVerticalTypes,
    skipProfileFields,
  });
  if (!validated.ok) {
    return Response.json(
      { error: validated.error, missing: validated.missing },
      { status: 400 },
    );
  }

  const consentIp = getClientIp(request);
  const now = new Date().toISOString();

  if (!validated.skipProfileFields) {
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
  }

  const rows = buildProviderDeclarationConsentRows(user.id, validated, {
    source: "api",
    ipAddress: consentIp,
    acceptedAt: now,
    alreadyAccepted,
  });

  if (rows.length > 0) {
    const { error: consentsError } = await admin
      .from("user_consents")
      .insert(rows);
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
  }

  const accepted = await loadAcceptedProviderDeclarationTypes(admin, user.id);

  return Response.json({
    success: true,
    tipo_proveedor: validated.skipProfileFields
      ? perfil?.tipo_proveedor ?? null
      : validated.tipo_proveedor,
    nif_cif: validated.skipProfileFields
      ? perfil?.nif_cif ?? null
      : validated.nif_cif,
    nombre_comercial: validated.skipProfileFields
      ? null
      : validated.nombre_comercial,
    accepted,
  });
}
