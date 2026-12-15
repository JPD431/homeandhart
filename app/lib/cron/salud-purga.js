import { createClient as createServiceClient } from "@supabase/supabase-js";
import {
  SALUD_PURGE_ESTADOS_INMEDIATOS,
  shouldPurgeSaludByAge,
} from "@/app/lib/salud-cuidado";

const BATCH_SIZE = 200;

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
 * Purga filas de booking_salud_cuidado:
 * - reservas canceladas / rechazadas (incl. caducadas vía estado rechazada)
 * - 30 días tras el fin efectivo del servicio
 *
 * Activo siempre (no depende de RETENTION.*). Idempotente, por lotes.
 *
 * @param {{ supabaseAdmin?: import("@supabase/supabase-js").SupabaseClient, now?: Date|string|number }} [opts]
 */
export async function runSaludCuidadoPurgaCron(opts = {}) {
  const admin = opts.supabaseAdmin || getAdmin();
  const now = opts.now ? new Date(opts.now) : new Date();
  const stats = {
    scanned: 0,
    deleted_estado: 0,
    deleted_age: 0,
    deleted: 0,
    errors: [],
  };

  if (!admin) {
    stats.errors.push("missing_supabase_admin");
    return stats;
  }

  let offset = 0;
  for (let guard = 0; guard < 100; guard += 1) {
    const { data: rows, error } = await admin
      .from("booking_salud_cuidado")
      .select(
        "booking_id, bookings!inner(id, estado, fecha_inicio, fecha_fin)",
      )
      .order("booking_id", { ascending: true })
      .range(offset, offset + BATCH_SIZE - 1);

    if (error) {
      stats.errors.push(`list: ${error.message}`);
      break;
    }

    const batch = rows || [];
    if (batch.length === 0) break;

    stats.scanned += batch.length;
    /** @type {string[]} */
    const deleteEstado = [];
    /** @type {string[]} */
    const deleteAge = [];

    for (const row of batch) {
      const booking = row.bookings;
      if (!booking) continue;
      if (SALUD_PURGE_ESTADOS_INMEDIATOS.includes(booking.estado)) {
        deleteEstado.push(row.booking_id);
        continue;
      }
      if (shouldPurgeSaludByAge(booking, now)) {
        deleteAge.push(row.booking_id);
      }
    }

    const ids = [...new Set([...deleteEstado, ...deleteAge])];
    if (ids.length > 0) {
      const { data: deleted, error: delError } = await admin
        .from("booking_salud_cuidado")
        .delete()
        .in("booking_id", ids)
        .select("booking_id");

      if (delError) {
        stats.errors.push(`delete: ${delError.message}`);
        break;
      }

      const deletedIds = new Set((deleted || []).map((d) => d.booking_id));
      stats.deleted += deletedIds.size;
      for (const id of deleteEstado) {
        if (deletedIds.has(id)) stats.deleted_estado += 1;
      }
      for (const id of deleteAge) {
        if (deletedIds.has(id)) stats.deleted_age += 1;
      }
      // Tras borrar, el rango se compacta: no avanzar offset.
    } else {
      offset += BATCH_SIZE;
    }

    if (batch.length < BATCH_SIZE) break;
  }

  return stats;
}
