"use client";

import { useState } from "react";
import { BRAND } from "@/app/components/brand";
import {
  getApplicableDocuments,
  getDocumentStatus,
  getNinosDocumentacionStatus,
  getMascotasDocumentacionStatus,
} from "@/app/lib/provider-documents";

const GREEN = "#085041";
const ORANGE = "#c47d1a";
const RED = "#b91c1c";

function normalizeProviderDocumentsMap(providerDocuments) {
  return Object.fromEntries(
    (providerDocuments || []).map((row) => [row.tipo, row.url]),
  );
}

function getDocumentStoredUrl(definition, profile, providerDocuments) {
  if (definition.storage === "profile") {
    return profile?.[definition.profileField] || null;
  }
  if (definition.storage === "tabla") {
    const map = normalizeProviderDocumentsMap(providerDocuments);
    return map[definition.tableTipo] || null;
  }
  return null;
}

function getNruText(services) {
  const aloj = (services || []).find((s) => s.vertical === "alojamiento");
  return String(aloj?.nru ?? "").trim();
}

function isMandatoryDefinition(def) {
  return def.required || def.requiredForPublish;
}

/** @returns {'pending' | 'verified' | 'rejected'} */
function getProviderReviewState(profile) {
  if (profile?.rechazado === true) return "rejected";
  if (profile?.verificado === true) return "verified";
  return "pending";
}

/**
 * Resumen de obligatorios faltantes (misma lógica que la vista; exportado para el badge).
 * @param {Object} profile
 * @param {Array} providerDocuments
 * @param {Array} services
 */
export function getMissingMandatoryDocumentsSummary(
  profile,
  providerDocuments = [],
  services = [],
) {
  const verticales = [
    ...new Set((services || []).map((s) => s.vertical).filter(Boolean)),
  ];
  const context = { profile, providerDocuments, services };
  const mandatory = getApplicableDocuments(verticales).filter(isMandatoryDefinition);
  const missingMandatory = mandatory.filter(
    (def) => !getDocumentStatus(def.id, context, verticales).uploaded,
  );

  return {
    missingMandatory,
    missingCount: missingMandatory.length,
    missingNruPdf: missingMandatory.some((d) => d.id === "nru_comprobante"),
    hasAlojamiento: verticales.includes("alojamiento"),
    verticales,
  };
}

function buildMissingDocsBanner(reviewState, missingMandatory) {
  const labels = missingMandatory.map((d) => d.label).join(", ");
  const count = missingMandatory.length;

  if (reviewState === "verified") {
    return {
      tone: "amber",
      title: "Verificado ✓.",
      body: `En el sistema no constan algunos documentos (${labels}); puede haberse verificado manualmente.`,
    };
  }

  if (reviewState === "rejected") {
    return {
      tone: "red",
      title: `Faltan ${count} documento(s) obligatorio(s):`,
      body: labels,
    };
  }

  return {
    tone: "red",
    title: `Faltan ${count} documento(s) obligatorio(s) — revísalos antes de aprobar.`,
    body: labels,
  };
}

const BANNER_TONES = {
  red: { borderColor: "#fecaca", backgroundColor: "#fef2f2", color: RED },
  amber: { borderColor: "#fcd34d", backgroundColor: "#fdf4e7", color: "#92400e" },
};

function mandatoryHint(def) {
  if (def.required && def.requiredForPublish) return null;
  if (def.requiredForPublish && !def.required) return "Necesario para publicar";
  return null;
}

function FileIcon({ className }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={1.5}
      stroke="currentColor"
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z"
      />
    </svg>
  );
}

function DocumentRow({
  definition,
  status,
  storedUrl,
  textValue,
  loading,
  onOpen,
  highlightMissing,
}) {
  const { uploaded } = status;
  const isText = definition.storage === "texto";
  const hint = mandatoryHint(definition);
  const canOpen = !isText && uploaded && storedUrl;

  return (
    <li
      className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2.5 text-sm"
      style={{
        borderColor: highlightMissing ? "#fecaca" : BRAND.border,
        backgroundColor: highlightMissing ? "#fef2f2" : undefined,
      }}
    >
      <FileIcon className="h-5 w-5 shrink-0 text-[#666]" />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-[#1a1a1a]">
          {definition.label}
          {hint && (
            <span className="ml-1 text-xs font-normal text-[#6b6b6b]">
              ({hint})
            </span>
          )}
        </p>
        {isText && uploaded && textValue && (
          <p className="mt-0.5 font-mono text-xs text-[#444]">NRU: {textValue}</p>
        )}
      </div>

      {uploaded ? (
        <span
          className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
          style={{ backgroundColor: "#e6f4f0", color: GREEN }}
        >
          Subido ✓
        </span>
      ) : (
        <span
          className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
          style={{ backgroundColor: "#fdf4e7", color: ORANGE }}
        >
          Falta ⚠
        </span>
      )}

      {canOpen && (
        <button
          type="button"
          disabled={loading}
          onClick={() => onOpen(definition.id, storedUrl)}
          className="shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-[#fafafa] disabled:cursor-wait disabled:opacity-60"
          style={{ borderColor: BRAND.primary, color: BRAND.primary }}
        >
          {loading ? "Abriendo…" : "Ver documento"}
        </button>
      )}
    </li>
  );
}

/**
 * Vista de documentos del proveedor para el panel admin.
 * @param {Object} props
 * @param {Object} props.profile - Fila profiles (doc_*_url, etc.)
 * @param {Array<{ tipo: string, url: string, vertical?: string | null }>} props.providerDocuments
 * @param {Array<{ vertical?: string, nru?: string }>} props.services
 * @param {boolean} [props.actionBusy]
 * @param {(requestableIds: string[], missingLabels: string[]) => void} [props.onSolicitarDocumentosNinos]
 * @param {() => void | Promise<void>} [props.onNinosDocsUpdated]
 * @param {(requestableIds: string[], missingLabels: string[]) => void} [props.onSolicitarDocumentosMascotas]
 * @param {() => void | Promise<void>} [props.onMascotasDocsUpdated]
 */
export default function AdminProviderDocuments({
  profile,
  providerDocuments = [],
  services = [],
  actionBusy = false,
  onSolicitarDocumentosNinos,
  onNinosDocsUpdated,
  onSolicitarDocumentosMascotas,
  onMascotasDocsUpdated,
}) {
  const [loadingDoc, setLoadingDoc] = useState(null);
  const [docError, setDocError] = useState("");
  const [ninosActionLoading, setNinosActionLoading] = useState(false);
  const [ninosActionError, setNinosActionError] = useState("");
  const [ninosActionSuccess, setNinosActionSuccess] = useState("");
  const [mascotasActionLoading, setMascotasActionLoading] = useState(false);
  const [mascotasActionError, setMascotasActionError] = useState("");
  const [mascotasActionSuccess, setMascotasActionSuccess] = useState("");

  const verticales = [
    ...new Set((services || []).map((s) => s.vertical).filter(Boolean)),
  ];
  const hasNinos = verticales.includes("ninos");
  const hasMascotas = verticales.includes("mascotas");
  const ninosDocsStatus = hasNinos
    ? getNinosDocumentacionStatus(profile)
    : null;
  const mascotasDocsStatus = hasMascotas
    ? getMascotasDocumentacionStatus(profile)
    : null;
  const context = { profile, providerDocuments, services };
  const applicable = getApplicableDocuments(verticales);

  const mandatory = applicable.filter(isMandatoryDefinition);
  const optionalUploaded = applicable.filter((def) => {
    if (def.scope !== "opcional") return false;
    return getDocumentStatus(def.id, context, verticales).uploaded;
  });

  const missingMandatory = mandatory.filter(
    (def) => !getDocumentStatus(def.id, context, verticales).uploaded,
  );

  const reviewState = getProviderReviewState(profile);
  const hasAlojamiento = verticales.includes("alojamiento");
  const missingNruPdf = missingMandatory.some((d) => d.id === "nru_comprobante");
  const nruText = getNruText(services);
  const missingBanner =
    missingMandatory.length > 0
      ? buildMissingDocsBanner(reviewState, missingMandatory)
      : null;
  const showNruPublishNotice =
    missingNruPdf &&
    hasAlojamiento &&
    (reviewState === "verified" || reviewState === "pending" || reviewState === "rejected");

  async function handleOpenDocument(docId, storedUrl) {
    setLoadingDoc(docId);
    setDocError("");

    try {
      const res = await fetch(
        `/api/admin/documento-url?storedUrl=${encodeURIComponent(storedUrl)}`,
      );
      const payload = await res.json().catch(() => ({}));

      if (!res.ok || !payload.url) {
        throw new Error(payload.error || "No se pudo abrir el documento");
      }

      window.open(payload.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      setDocError(err.message || "No se pudo abrir el documento.");
    } finally {
      setLoadingDoc(null);
    }
  }

  async function handleAprobarDocumentacionNinos() {
    if (!profile?.id || !ninosDocsStatus?.allUploaded) return;

    setNinosActionLoading(true);
    setNinosActionError("");
    setNinosActionSuccess("");

    try {
      const res = await fetch(
        `/api/admin/providers/${profile.id}/aprobar-documentacion-ninos`,
        { method: "POST" },
      );
      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        const faltantes = Array.isArray(payload.faltantes)
          ? `: ${payload.faltantes.join(", ")}`
          : "";
        throw new Error(
          (payload.error || "No se pudo aprobar la documentación") + faltantes,
        );
      }

      setNinosActionSuccess(
        payload.already_approved
          ? "La documentación de niñera ya estaba aprobada."
          : "Documentación de niñera aprobada. El proveedor ya puede activar sus servicios.",
      );
      await onNinosDocsUpdated?.();
    } catch (err) {
      setNinosActionError(err.message || "Error al aprobar.");
    } finally {
      setNinosActionLoading(false);
    }
  }

  async function handleRevocarDocumentacionNinos() {
    if (!profile?.id) return;
    if (
      !window.confirm(
        "¿Revocar la aprobación de documentación de niñera? Se pausarán sus servicios de niñera activos.",
      )
    ) {
      return;
    }

    setNinosActionLoading(true);
    setNinosActionError("");
    setNinosActionSuccess("");

    try {
      const res = await fetch(
        `/api/admin/providers/${profile.id}/revocar-documentacion-ninos`,
        { method: "POST" },
      );
      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(payload.error || "No se pudo revocar la aprobación");
      }

      const paused = payload.servicios_ninos_pausados ?? 0;
      setNinosActionSuccess(
        `Aprobación revocada. Servicios de niñera pausados: ${paused}.`,
      );
      await onNinosDocsUpdated?.();
    } catch (err) {
      setNinosActionError(err.message || "Error al revocar.");
    } finally {
      setNinosActionLoading(false);
    }
  }

  async function handleAprobarDocumentacionMascotas() {
    if (!profile?.id || !mascotasDocsStatus?.allUploaded) return;

    setMascotasActionLoading(true);
    setMascotasActionError("");
    setMascotasActionSuccess("");

    try {
      const res = await fetch(
        `/api/admin/providers/${profile.id}/aprobar-documentacion-mascotas`,
        { method: "POST" },
      );
      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        const faltantes = Array.isArray(payload.faltantes)
          ? `: ${payload.faltantes.join(", ")}`
          : "";
        throw new Error(
          (payload.error || "No se pudo aprobar la documentación") + faltantes,
        );
      }

      setMascotasActionSuccess(
        payload.already_approved
          ? "La documentación de mascotas ya estaba aprobada."
          : "Documentación de mascotas aprobada. El proveedor ya puede activar sus servicios.",
      );
      await onMascotasDocsUpdated?.();
    } catch (err) {
      setMascotasActionError(err.message || "Error al aprobar.");
    } finally {
      setMascotasActionLoading(false);
    }
  }

  async function handleRevocarDocumentacionMascotas() {
    if (!profile?.id) return;
    if (
      !window.confirm(
        "¿Revocar la aprobación de documentación de mascotas? Se pausarán sus servicios de mascotas activos.",
      )
    ) {
      return;
    }

    setMascotasActionLoading(true);
    setMascotasActionError("");
    setMascotasActionSuccess("");

    try {
      const res = await fetch(
        `/api/admin/providers/${profile.id}/revocar-documentacion-mascotas`,
        { method: "POST" },
      );
      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(payload.error || "No se pudo revocar la aprobación");
      }

      const paused = payload.servicios_mascotas_pausados ?? 0;
      setMascotasActionSuccess(
        `Aprobación revocada. Servicios de mascotas pausados: ${paused}.`,
      );
      await onMascotasDocsUpdated?.();
    } catch (err) {
      setMascotasActionError(err.message || "Error al revocar.");
    } finally {
      setMascotasActionLoading(false);
    }
  }

  if (verticales.length === 0) {
    return (
      <div className="mt-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#6b6b6b]">
          Documentos
        </p>
        <p className="mt-1 text-sm text-[#6b6b6b]">
          Sin servicios registrados — no hay documentos aplicables todavía.
        </p>
      </div>
    );
  }

  return (
    <div className="mt-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-[#6b6b6b]">
        Documentos
      </p>

      {missingBanner && (
        <div
          className="mt-2 rounded-xl border px-3 py-2.5 text-sm"
          style={BANNER_TONES[missingBanner.tone]}
        >
          <strong>{missingBanner.title}</strong>{" "}
          {missingBanner.body}
          {showNruPublishNotice && reviewState !== "verified" && (
            <span className="mt-1 block text-xs">
              El PDF de resolución NRU es necesario para publicar alojamiento.
            </span>
          )}
        </div>
      )}

      {showNruPublishNotice && reviewState === "verified" && (
        <div
          className="mt-2 rounded-xl border px-3 py-2.5 text-xs"
          style={BANNER_TONES.amber}
        >
          Falta el PDF de resolución NRU — necesario para publicar el alojamiento
          (el proveedor ya está verificado; conviene solicitarlo si aún no consta).
        </div>
      )}

      {docError && <p className="mt-2 text-xs text-red-600">{docError}</p>}

      <div className="mt-3">
        <p className="mb-2 text-xs font-semibold text-[#444]">Obligatorios</p>
        {mandatory.length === 0 ? (
          <p className="text-sm text-[#6b6b6b]">Ninguno aplicable.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {mandatory.map((def) => {
              const status = getDocumentStatus(def.id, context, verticales);
              const storedUrl = getDocumentStoredUrl(
                def,
                profile,
                providerDocuments,
              );
              const highlightMissing =
                !status.uploaded &&
                (def.id === "nru_comprobante" || def.required);

              return (
                <DocumentRow
                  key={def.id}
                  definition={def}
                  status={status}
                  storedUrl={storedUrl}
                  textValue={def.id === "nru_texto" ? nruText : undefined}
                  loading={loadingDoc === def.id}
                  onOpen={handleOpenDocument}
                  highlightMissing={highlightMissing}
                />
              );
            })}
          </ul>
        )}
      </div>

      {optionalUploaded.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-xs font-semibold text-[#444]">
            Opcionales subidos
          </p>
          <ul className="flex flex-col gap-2">
            {optionalUploaded.map((def) => {
              const status = getDocumentStatus(def.id, context, verticales);
              const storedUrl = getDocumentStoredUrl(
                def,
                profile,
                providerDocuments,
              );

              return (
                <DocumentRow
                  key={def.id}
                  definition={def}
                  status={status}
                  storedUrl={storedUrl}
                  loading={loadingDoc === def.id}
                  onOpen={handleOpenDocument}
                  highlightMissing={false}
                />
              );
            })}
          </ul>
        </div>
      )}

      {optionalUploaded.length === 0 && mandatory.every((def) => {
        const s = getDocumentStatus(def.id, context, verticales);
        return s.uploaded;
      }) && (
        <p className="mt-2 text-xs text-[#6b6b6b]">
          Sin documentos opcionales subidos.
        </p>
      )}

      {hasNinos && ninosDocsStatus && (
        <div
          className="mt-5 rounded-xl border px-3 py-3"
          style={{
            borderColor: ninosDocsStatus.approved ? "#a7d7c5" : "#fcd34d",
            backgroundColor: ninosDocsStatus.approved ? "#f0faf6" : "#fffbeb",
          }}
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-[#444]">
            Documentación de niñera
          </p>
          <p className="mt-1 text-sm text-[#444]">
            Revisa DNI y certificado de delitos de naturaleza sexual (con fecha
            de emisión). Si están bien, aprueba; si faltan, solicítalos.
          </p>
          {ninosDocsStatus.sexualesEmitidoAt ? (
            <p className="mt-1 text-sm text-[#444]">
              Fecha de emisión del certificado sexual:{" "}
              <strong>{ninosDocsStatus.sexualesEmitidoAt}</strong>
            </p>
          ) : !ninosDocsStatus.approved ? (
            <p className="mt-1 text-sm font-medium" style={{ color: RED }}>
              Sin fecha de emisión del certificado sexual — no se puede aprobar.
            </p>
          ) : null}

          {ninosDocsStatus.approved ? (
            <p className="mt-2 text-sm font-medium" style={{ color: GREEN }}>
              Documentación aprobada
              {ninosDocsStatus.approvedAt
                ? ` · ${new Date(ninosDocsStatus.approvedAt).toLocaleDateString("es-ES", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}`
                : ""}
            </p>
          ) : ninosDocsStatus.allUploaded && ninosDocsStatus.hasSexualesEmitidoAt ? (
            <p className="mt-2 text-sm font-medium" style={{ color: ORANGE }}>
              Documentos subidos — pendientes de aprobación.
            </p>
          ) : (
            <p className="mt-2 text-sm font-medium" style={{ color: RED }}>
              Faltan: {ninosDocsStatus.missingLabels.join(", ")}
            </p>
          )}

          {ninosActionError && (
            <p className="mt-2 text-xs text-red-600">{ninosActionError}</p>
          )}
          {ninosActionSuccess && (
            <p className="mt-2 text-xs" style={{ color: GREEN }}>
              {ninosActionSuccess}
            </p>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            {!ninosDocsStatus.approved && (
              <>
                <button
                  type="button"
                  disabled={
                    !ninosDocsStatus.allUploaded ||
                    !ninosDocsStatus.hasSexualesEmitidoAt ||
                    ninosActionLoading ||
                    actionBusy
                  }
                  onClick={handleAprobarDocumentacionNinos}
                  title={
                    ninosDocsStatus.allUploaded &&
                    ninosDocsStatus.hasSexualesEmitidoAt
                      ? "Aprobar documentación de niñera"
                      : `Faltan: ${ninosDocsStatus.missingLabels.join(", ")}`
                  }
                  className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                  style={{ backgroundColor: GREEN }}
                >
                  {ninosActionLoading
                    ? "Guardando…"
                    : "Aprobar documentación de niñera"}
                </button>
                <button
                  type="button"
                  disabled={ninosActionLoading || actionBusy}
                  onClick={() =>
                    onSolicitarDocumentosNinos?.(
                      ninosDocsStatus.requestableIds,
                      ninosDocsStatus.missingLabels,
                    )
                  }
                  className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                  style={{ backgroundColor: ORANGE }}
                >
                  Solicitar documentos
                  {!ninosDocsStatus.allUploaded
                    ? ` (${ninosDocsStatus.missing.length})`
                    : ""}
                </button>
              </>
            )}
            {ninosDocsStatus.approved && (
              <button
                type="button"
                disabled={ninosActionLoading || actionBusy}
                onClick={handleRevocarDocumentacionNinos}
                className="rounded-lg border px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50"
                style={{ borderColor: "#fecaca" }}
              >
                {ninosActionLoading
                  ? "Guardando…"
                  : "Revocar aprobación de niñera"}
              </button>
            )}
          </div>
        </div>
      )}

      {hasMascotas && mascotasDocsStatus && (
        <div
          className="mt-5 rounded-xl border px-3 py-3"
          style={{
            borderColor: mascotasDocsStatus.approved ? "#a7d7c5" : "#fcd34d",
            backgroundColor: mascotasDocsStatus.approved ? "#f0faf6" : "#fffbeb",
          }}
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-[#444]">
            Documentación de mascotas
          </p>
          <p className="mt-1 text-sm text-[#444]">
            Revisa el DNI (ya no se exigen antecedentes penales ni certificado
            de delitos sexuales). Si está bien, aprueba; si falta, solicítalo.
          </p>

          {mascotasDocsStatus.approved ? (
            <p className="mt-2 text-sm font-medium" style={{ color: GREEN }}>
              Documentación aprobada
              {mascotasDocsStatus.approvedAt
                ? ` · ${new Date(mascotasDocsStatus.approvedAt).toLocaleDateString("es-ES", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}`
                : ""}
            </p>
          ) : mascotasDocsStatus.allUploaded ? (
            <p className="mt-2 text-sm font-medium" style={{ color: ORANGE }}>
              DNI subido — pendiente de aprobación.
            </p>
          ) : (
            <p className="mt-2 text-sm font-medium" style={{ color: RED }}>
              Faltan: {mascotasDocsStatus.missingLabels.join(", ")}
            </p>
          )}

          {mascotasActionError && (
            <p className="mt-2 text-xs text-red-600">{mascotasActionError}</p>
          )}
          {mascotasActionSuccess && (
            <p className="mt-2 text-xs" style={{ color: GREEN }}>
              {mascotasActionSuccess}
            </p>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            {!mascotasDocsStatus.approved && (
              <>
                <button
                  type="button"
                  disabled={
                    !mascotasDocsStatus.allUploaded ||
                    mascotasActionLoading ||
                    actionBusy
                  }
                  onClick={handleAprobarDocumentacionMascotas}
                  title={
                    mascotasDocsStatus.allUploaded
                      ? "Aprobar documentación de mascotas"
                      : `Faltan: ${mascotasDocsStatus.missingLabels.join(", ")}`
                  }
                  className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                  style={{ backgroundColor: GREEN }}
                >
                  {mascotasActionLoading
                    ? "Guardando…"
                    : "Aprobar documentación de mascotas"}
                </button>
                <button
                  type="button"
                  disabled={mascotasActionLoading || actionBusy}
                  onClick={() =>
                    (onSolicitarDocumentosMascotas ||
                      onSolicitarDocumentosNinos)?.(
                      mascotasDocsStatus.requestableIds,
                      mascotasDocsStatus.missingLabels,
                    )
                  }
                  className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                  style={{ backgroundColor: ORANGE }}
                >
                  Solicitar documentos
                  {!mascotasDocsStatus.allUploaded
                    ? ` (${mascotasDocsStatus.missing.length})`
                    : ""}
                </button>
              </>
            )}
            {mascotasDocsStatus.approved && (
              <button
                type="button"
                disabled={mascotasActionLoading || actionBusy}
                onClick={handleRevocarDocumentacionMascotas}
                className="rounded-lg border px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50"
                style={{ borderColor: "#fecaca" }}
              >
                {mascotasActionLoading
                  ? "Guardando…"
                  : "Revocar aprobación de mascotas"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
