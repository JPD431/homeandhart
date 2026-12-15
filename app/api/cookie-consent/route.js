import { createClient as createServiceClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { validateCookieConsentPayload } from "@/app/lib/cookie-consent-server";
import { enforceRateLimit } from "@/app/lib/rate-limit";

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
 * POST /api/cookie-consent
 * Registra una decisión de cookies (historial). No guarda IP ni user-agent.
 * user_id solo desde sesión; se ignora cualquier user_id del cuerpo.
 */
export async function POST(request) {
  const limited = await enforceRateLimit(request, {
    limit: 30,
    window: "1 m",
    prefix: "cookie-consent",
  });
  if (limited) return limited;

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body inválido" }, { status: 400 });
  }

  // Nunca confiar en user_id del cliente
  if (body && typeof body === "object") {
    delete body.user_id;
    delete body.userId;
  }

  const validated = validateCookieConsentPayload(body);
  if (!validated.ok) {
    return NextResponse.json(
      { error: validated.error, code: validated.code },
      { status: 400 },
    );
  }

  let userId = null;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user?.id) userId = user.id;
  } catch {
    // sin sesión → visitor anónimo
  }

  const admin = getAdmin();
  if (!admin) {
    return NextResponse.json(
      { error: "Servicio no disponible" },
      { status: 503 },
    );
  }

  const { error } = await admin.from("cookie_consent_log").insert({
    visitor_id: validated.value.visitor_id,
    user_id: userId,
    version: validated.value.version,
    tecnicas: true,
    analitica: validated.value.analitica,
    publicidad: validated.value.publicidad,
    decided_at: validated.value.decided_at,
  });

  if (error) {
    console.error("[cookie-consent] insert:", error.message);
    return NextResponse.json(
      { error: "No se pudo guardar la decisión" },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true });
}
