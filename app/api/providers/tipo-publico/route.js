import { createClient as createServiceClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

const supabaseAdmin = createServiceClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

/**
 * GET /api/providers/tipo-publico?ids=uuid,uuid
 * Devuelve solo tipo_proveedor (particular|profesional|null) por id de perfil.
 */
export async function GET(request) {
  const raw = request.nextUrl.searchParams.get("ids") || "";
  const ids = [
    ...new Set(
      raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].slice(0, 20);

  if (ids.length === 0) {
    return NextResponse.json({ tipos: {} });
  }

  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("id, tipo_proveedor")
    .in("id", ids);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  /** @type {Record<string, string | null>} */
  const tipos = {};
  for (const id of ids) tipos[id] = null;
  for (const row of data || []) {
    const tipo =
      row.tipo_proveedor === "particular" || row.tipo_proveedor === "profesional"
        ? row.tipo_proveedor
        : null;
    tipos[row.id] = tipo;
  }

  return NextResponse.json({ tipos });
}
