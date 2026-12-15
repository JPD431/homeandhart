import { createClient as createServiceClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  DECLARACION_CONSENT_TYPES,
  validateAndRecordDeclaracionConsent,
} from "@/app/lib/declaracion-consents";
import { getClientIp } from "@/app/lib/rate-limit";

const supabaseAdmin = createServiceClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
);

/**
 * Registra la aceptación de TEXTO_CONSENTIMIENTO_DNI en user_consents.
 * Debe llamarse ANTES de persistUserDni; si falla, no subir el documento.
 */
export async function POST(request) {
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const declared =
    body?.dni_consentimiento ??
    body?.dniConsentimiento ??
    body?.consent ??
    body?.declaracion_dni;

  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const consentResult = await validateAndRecordDeclaracionConsent(
    supabaseAdmin,
    {
      userId: user.id,
      documentType: DECLARACION_CONSENT_TYPES.dni,
      declared,
      ipAddress: getClientIp(request),
      source: "api",
    },
  );

  if (!consentResult.ok) {
    return NextResponse.json(
      {
        error: consentResult.error,
        code: consentResult.code,
        missing: consentResult.missing,
      },
      { status: consentResult.status || 400 },
    );
  }

  return NextResponse.json({ ok: true });
}
