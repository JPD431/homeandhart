"use client";

import { useCallback, useEffect, useState } from "react";
import { BRAND } from "@/app/components/brand";

const GREEN = "#085041";
const RED = "#b91c1c";

function fullName(p) {
  return [p?.nombre, p?.apellido].filter(Boolean).join(" ") || "Sin nombre";
}

function formatDate(value) {
  if (!value) return "—";
  return new Date(value).toLocaleString("es-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function labelSenales(senales) {
  if (!Array.isArray(senales) || senales.length === 0) return "—";
  return senales.join(", ");
}

/**
 * @param {Object} props
 * @param {(msg: string) => void} [props.onSuccess]
 * @param {(msg: string) => void} [props.onError]
 * @param {(count: number) => void} [props.onMeta]
 */
export default function AdminReferidosRetenidosTab({
  onSuccess,
  onError,
  onMeta,
}) {
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState([]);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/referidos-retenidos");
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || "Error al cargar premios retenidos");
      }
      setItems(payload.items ?? []);
      onMeta?.(payload.meta?.total ?? 0);
    } catch (err) {
      onError?.(err.message || "Error al cargar premios retenidos");
      setItems([]);
      onMeta?.(0);
    } finally {
      setLoading(false);
    }
  }, [onError, onMeta]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(id, action) {
    setBusyId(`${id}:${action}`);
    try {
      const res = await fetch(
        `/api/admin/referidos-retenidos/${id}/${action}`,
        { method: "POST", headers: { "Content-Type": "application/json" } },
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || `No se pudo ${action}`);
      }
      onSuccess?.(
        action === "conceder"
          ? "Premio concedido correctamente."
          : "Premio denegado.",
      );
      await load();
    } catch (err) {
      onError?.(err.message || "Error al resolver");
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return (
      <p className="text-sm text-[#666]" style={{ fontFamily: "inherit" }}>
        Cargando premios retenidos…
      </p>
    );
  }

  const retenidos = items.filter((i) => i.tipo_cola !== "revision");
  const revisiones = items.filter((i) => i.tipo_cola === "revision");

  if (items.length === 0) {
    return (
      <div
        className="rounded-lg border px-4 py-6 text-sm text-[#666]"
        style={{ borderColor: BRAND.border, background: "#fff" }}
      >
        No hay premios de referido retenidos ni pendientes de revisión.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {revisiones.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h3 className="m-0 text-base font-semibold text-[#1a1a1a]">
            Premios a revisar
          </h3>
          <p className="m-0 text-sm text-[#555]">
            El premio se concedió pero el cupo ya estaba usado cuando la reserva
            origen se canceló o reembolsó. No se ha dejado saldo negativo; revisa
            manualmente.
          </p>
          {revisiones.map((item) => (
            <div
              key={item.id}
              className="rounded-lg border bg-white p-4"
              style={{ borderColor: BRAND.border }}
            >
              <div className="text-sm leading-relaxed text-[#333]">
                <p className="m-0 font-medium text-[#1a1a1a]">
                  {formatDate(item.created_at)} ·{" "}
                  {item.resuelto_motivo || item.motivo || "revision"}
                </p>
                <p className="mt-2 m-0">
                  <strong>Referidor:</strong> {fullName(item.referidor)}{" "}
                  <span className="text-[#888]">
                    ({item.referidor_id?.slice(0, 8)}…)
                  </span>
                </p>
                <p className="mt-1 m-0">
                  <strong>Invitado:</strong> {fullName(item.referido)}{" "}
                  <span className="text-[#888]">
                    ({item.referido_id?.slice(0, 8)}…)
                  </span>
                </p>
                <p className="mt-1 m-0">
                  <strong>Reserva:</strong>{" "}
                  {item.booking_id ? (
                    <a
                      href={`/reserva/${item.booking_id}`}
                      className="underline"
                      style={{ color: BRAND.primary }}
                    >
                      {item.booking_id.slice(0, 8)}…
                    </a>
                  ) : (
                    "—"
                  )}
                </p>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {retenidos.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h3 className="m-0 text-base font-semibold text-[#1a1a1a]">
            Premios retenidos (antifraude)
          </h3>
          <p className="m-0 text-sm text-[#555]">
            Premios retenidos por señales antifraude (huella de tarjeta o IP +
            teléfono). Conceder aplica el premio respetando el tope anual;
            Denegar lo cierra.
          </p>
          {retenidos.map((item) => (
            <div
              key={item.id}
              className="rounded-lg border bg-white p-4"
              style={{ borderColor: BRAND.border }}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 text-sm leading-relaxed text-[#333]">
                  <p className="m-0 font-medium text-[#1a1a1a]">
                    {formatDate(item.created_at)} · {item.motivo || "retenido"}
                  </p>
                  <p className="mt-2 m-0">
                    <strong>Referidor:</strong> {fullName(item.referidor)}{" "}
                    <span className="text-[#888]">
                      ({item.referidor_id?.slice(0, 8)}…)
                    </span>
                  </p>
                  <p className="mt-1 m-0">
                    <strong>Invitado:</strong> {fullName(item.referido)}{" "}
                    <span className="text-[#888]">
                      ({item.referido_id?.slice(0, 8)}…)
                    </span>
                  </p>
                  <p className="mt-1 m-0">
                    <strong>Reserva:</strong>{" "}
                    {item.booking_id ? (
                      <a
                        href={`/reserva/${item.booking_id}`}
                        className="underline"
                        style={{ color: BRAND.primary }}
                      >
                        {item.booking_id.slice(0, 8)}…
                      </a>
                    ) : (
                      "—"
                    )}
                  </p>
                  <p className="mt-1 m-0">
                    <strong>Señales:</strong> {labelSenales(item.senales)}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    disabled={Boolean(busyId)}
                    onClick={() => act(item.id, "conceder")}
                    className="min-h-[44px] rounded-md px-4 text-sm font-semibold text-white disabled:opacity-50"
                    style={{ backgroundColor: GREEN }}
                  >
                    {busyId === `${item.id}:conceder` ? "…" : "Conceder"}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyId)}
                    onClick={() => act(item.id, "denegar")}
                    className="min-h-[44px] rounded-md px-4 text-sm font-semibold text-white disabled:opacity-50"
                    style={{ backgroundColor: RED }}
                  >
                    {busyId === `${item.id}:denegar` ? "…" : "Denegar"}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}
