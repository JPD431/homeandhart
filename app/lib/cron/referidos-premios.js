import { createClient } from "@supabase/supabase-js";
import { processReferidosPremiosPendientes } from "@/app/lib/referidos";

/**
 * Reintenta premios de referido pendientes (p. ej. tras las 72 h de incidencias).
 */
export async function runReferidosPremiosCron() {
  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
  );

  return processReferidosPremiosPendientes(supabaseAdmin, { limit: 150 });
}
