import Stripe from "stripe";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { runReembolsosPendientes } from "@/app/lib/reembolso-fiable";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Supabase admin no configurado");
  }
  return createServiceClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/**
 * Reintenta reembolsos Stripe en 'pendiente' (cron diario).
 */
export async function runReembolsosPendientesCron() {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new Error("STRIPE_SECRET_KEY no configurada");
  }
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  const supabaseAdmin = getSupabaseAdmin();
  return runReembolsosPendientes(supabaseAdmin, stripe);
}
