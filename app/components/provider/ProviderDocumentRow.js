"use client";

import { BRAND } from "@/app/components/brand";
import { DOCUMENT_LABELS } from "@/app/lib/provider-form-labels";
import { GREEN, ORANGE, PRIMARY } from "@/app/lib/provider-verticals";

/**
 * @param {Object} props
 * @param {{ id: string, label: string, required?: boolean, requiredForPublish?: boolean, storage?: string, scope?: string }} props.definition
 * @param {{ state: string, uploaded: boolean }} props.status
 * @param {boolean} [props.uploading]
 * @param {(docId: string, meta?: { emitidoAt?: string }) => void} [props.onUpload]
 * @param {string} [props.hint]
 * @param {boolean} [props.highlighted]
 * @param {string} [props.emitidoAt]
 * @param {(value: string) => void} [props.onEmitidoAtChange]
 * @param {string} [props.emitidoAtError]
 */
export default function ProviderDocumentRow({
  definition,
  status,
  uploading = false,
  onUpload,
  hint,
  highlighted = false,
  emitidoAt = "",
  onEmitidoAtChange,
  emitidoAtError = "",
}) {
  const isTextField = definition.storage === "texto";
  const needsEmitidoAt = definition.id === "certificado_delitos_sexuales";
  const { uploaded, state } = status;
  const publishOnly =
    !definition.required && definition.requiredForPublish === true;

  let statusLabel = DOCUMENT_LABELS.opcional;
  let statusColor = "#6b6b6b";

  if (uploading) {
    statusLabel = DOCUMENT_LABELS.subiendo;
    statusColor = PRIMARY;
  } else if (uploaded) {
    statusLabel = DOCUMENT_LABELS.yaLoTenemos;
    statusColor = GREEN;
  } else if (state === "missing") {
    statusLabel = publishOnly
      ? DOCUMENT_LABELS.pendientePublicar
      : DOCUMENT_LABELS.faltaSubir;
    statusColor = ORANGE;
  } else if (state === "optional_empty") {
    statusLabel = DOCUMENT_LABELS.opcional;
    statusColor = "#6b6b6b";
  }

  const showUpload = !isTextField && onUpload;
  const showChange = showUpload && uploaded && !uploading;
  const canUpload =
    !needsEmitidoAt || (typeof emitidoAt === "string" && emitidoAt.trim() !== "");

  return (
    <div
      className="flex flex-col gap-2 rounded-xl border p-3"
      style={{
        borderColor: highlighted ? ORANGE : BRAND.border,
        backgroundColor: highlighted ? "#fdf4e7" : undefined,
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-[#1a1a1a]">
            {definition.label}
            {publishOnly && !uploaded && (
              <span className="ml-1 text-xs font-normal text-[#6b6b6b]">
                (necesario para publicar)
              </span>
            )}
            {definition.scope === "opcional" && (
              <span className="ml-1 text-xs font-normal text-[#6b6b6b]">
                (opcional)
              </span>
            )}
          </p>
          {hint && (
            <p className="mt-0.5 text-xs text-[#6b6b6b]">{hint}</p>
          )}
          <p className="mt-0.5 text-xs" style={{ color: statusColor }}>
            {statusLabel}
            {uploaded && needsEmitidoAt && emitidoAt ? (
              <span className="ml-1 text-[#6b6b6b]">
                · emisión {emitidoAt}
              </span>
            ) : null}
          </p>
        </div>
        {showUpload && (
          <button
            type="button"
            onClick={() =>
              onUpload(
                definition.id,
                needsEmitidoAt ? { emitidoAt: emitidoAt.trim() } : undefined,
              )
            }
            disabled={uploading || !canUpload}
            className="shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
            style={{ borderColor: PRIMARY, color: PRIMARY }}
          >
            {uploading
              ? "…"
              : showChange
                ? DOCUMENT_LABELS.cambiar
                : DOCUMENT_LABELS.subir}
          </button>
        )}
      </div>

      {needsEmitidoAt && onEmitidoAtChange ? (
        <div>
          <label
            htmlFor={`emitido-at-${definition.id}`}
            className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-[#6b6b6b]"
          >
            Fecha de emisión del certificado
          </label>
          <input
            id={`emitido-at-${definition.id}`}
            type="date"
            value={emitidoAt}
            onChange={(e) => onEmitidoAtChange(e.target.value)}
            className="min-h-[40px] w-full max-w-xs rounded-lg border px-3 text-sm"
            style={{ borderColor: emitidoAtError ? "#f1c0c0" : BRAND.border }}
          />
          {emitidoAtError ? (
            <p className="mt-1 text-xs text-red-700">{emitidoAtError}</p>
          ) : (
            <p className="mt-1 text-xs text-[#6b6b6b]">
              Obligatoria. No puede ser futura ni tener más de 1 año.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
