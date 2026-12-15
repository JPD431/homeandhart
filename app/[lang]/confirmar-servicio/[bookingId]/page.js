"use client";

import { useEffect, useState } from "react";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { useLang } from "@/app/lib/LangContext";
import { useTranslation } from "@/app/lib/i18n";

export default function ConfirmarServicioPage() {
  const { lang } = useLang();
  const t = useTranslation(lang);
  const tc = t.confirmarServicio;
  const { bookingId } = useParams();
  const searchParams = useSearchParams();
  const resultado = searchParams.get("resultado");
  const token = searchParams.get("token");
  const router = useRouter();
  const [estado, setEstado] = useState("cargando");
  const [motivo, setMotivo] = useState("");
  const [comentario, setComentario] = useState("");
  const [declaracion, setDeclaracion] = useState(false);

  useEffect(() => {
    if (!token) {
      setEstado("no_autorizado");
      return;
    }

    if (resultado === "ok") {
      confirmarOk();
    } else {
      setEstado("formulario_problema");
    }
  }, [resultado, token]);

  async function confirmarOk() {
    try {
      const res = await fetch("/api/bookings/completar-cliente", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, token }),
      });

      if (!res.ok) {
        setEstado("no_autorizado");
        return;
      }

      setEstado("confirmado");
    } catch (err) {
      console.error("Error completando reserva / liberando pago:", err);
      setEstado("no_autorizado");
    }
  }

  async function reportarProblema() {
    if (!declaracion || !motivo.trim() || !comentario.trim()) return;
    try {
      const res = await fetch("/api/bookings/reportar-problema", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId,
          token,
          motivo: motivo.trim(),
          comentario,
          declaracion_incidencia: true,
          lang,
        }),
      });

      if (!res.ok) {
        setEstado("no_autorizado");
        return;
      }

      setEstado("reportado");
    } catch (err) {
      console.error("Error reportando problema:", err);
      setEstado("no_autorizado");
    }
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#f7f5f2",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <div
        style={{
          background: "#fff",
          borderRadius: 16,
          padding: "40px 32px",
          maxWidth: 480,
          width: "100%",
          textAlign: "center",
          border: "0.5px solid #e8e4de",
        }}
      >
        {estado === "no_autorizado" && (
          <>
            <div style={{ fontSize: 48, marginBottom: 16 }}>🔒</div>
            <h1
              style={{
                fontFamily: "Georgia,serif",
                fontSize: 24,
                color: "#2a3a4a",
                marginBottom: 8,
              }}
            >
              {tc.enlaceNoValido}
            </h1>
            <p style={{ fontSize: 14, color: "#6b6b6b" }}>
              {tc.enlaceExpirado}
            </p>
          </>
        )}

        {estado === "confirmado" && (
          <>
            <div style={{ fontSize: 48, marginBottom: 16 }}>✅</div>
            <h1
              style={{
                fontFamily: "Georgia,serif",
                fontSize: 24,
                color: "#2a3a4a",
                marginBottom: 8,
              }}
            >
              {tc.gracias}
            </h1>
            <p style={{ fontSize: 14, color: "#6b6b6b" }}>
              {tc.servicioRealizado}
            </p>
            <button
              onClick={() => router.push(`/resena/${bookingId}`)}
              style={{
                marginTop: 20,
                background: "#1d4f91",
                color: "#fff",
                border: "none",
                padding: "12px 24px",
                borderRadius: 6,
                fontSize: 14,
                cursor: "pointer",
              }}
            >
              {tc.dejarResena}
            </button>
          </>
        )}

        {estado === "formulario_problema" && (
          <>
            <div style={{ fontSize: 48, marginBottom: 16 }}>⚠️</div>
            <h1
              style={{
                fontFamily: "Georgia,serif",
                fontSize: 24,
                color: "#2a3a4a",
                marginBottom: 8,
              }}
            >
              {tc.cuentanosQuePaso}
            </h1>
            <p style={{ fontSize: 13, color: "#6b6b6b", marginBottom: 16 }}>
              {tc.equipoContactara}
            </p>
            <label
              htmlFor="motivo-incidencia-email"
              style={{
                display: "block",
                textAlign: "left",
                fontSize: 12,
                fontWeight: 600,
                color: "#444",
                marginBottom: 6,
              }}
            >
              {t?.declaraciones?.motivoLabel || "Motivo:"}
            </label>
            <input
              id="motivo-incidencia-email"
              type="text"
              value={motivo}
              maxLength={120}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder={
                t?.declaraciones?.motivoAyuda ||
                "Resume en pocas palabras qué ha pasado"
              }
              style={{
                width: "100%",
                padding: 12,
                borderRadius: 8,
                border: "1px solid #e8e4de",
                fontSize: 13,
                marginBottom: 6,
              }}
            />
            <p
              style={{
                textAlign: "left",
                fontSize: 13,
                fontWeight: 400,
                fontStyle: "normal",
                color: "#4a4a4a",
                marginBottom: 12,
              }}
            >
              {t?.declaraciones?.motivoAyuda ||
                "Resume en pocas palabras qué ha pasado"}
            </p>
            <textarea
              value={comentario}
              onChange={(e) => setComentario(e.target.value)}
              placeholder={tc.describePlaceholder}
              style={{
                width: "100%",
                minHeight: 100,
                padding: 12,
                borderRadius: 8,
                border: "1px solid #e8e4de",
                fontSize: 13,
                marginBottom: 12,
              }}
            />
            <label
              htmlFor="declaracion-incidencia-email"
              style={{
                display: "flex",
                gap: 8,
                alignItems: "flex-start",
                textAlign: "left",
                fontSize: 12,
                color: "#444",
                marginBottom: 16,
                cursor: "pointer",
              }}
            >
              <input
                id="declaracion-incidencia-email"
                type="checkbox"
                checked={declaracion}
                onChange={(e) => setDeclaracion(e.target.checked)}
                style={{ marginTop: 2 }}
              />
              <span>
                {t?.declaraciones?.incidencia ||
                  "Declaro que la información y las pruebas que aporto son veraces. Entiendo que el pago quedará retenido mientras se revisa la Incidencia."}
              </span>
            </label>
            <button
              onClick={reportarProblema}
              disabled={
                !declaracion || !comentario.trim() || !motivo.trim()
              }
              style={{
                width: "100%",
                background: "#c47d1a",
                color: "#fff",
                border: "none",
                padding: "12px 24px",
                borderRadius: 6,
                fontSize: 14,
                cursor:
                  !declaracion || !comentario.trim() || !motivo.trim()
                    ? "not-allowed"
                    : "pointer",
                opacity:
                  !declaracion || !comentario.trim() || !motivo.trim()
                    ? 0.5
                    : 1,
              }}
            >
              {tc.enviarReporte}
            </button>
          </>
        )}

        {estado === "reportado" && (
          <>
            <div style={{ fontSize: 48, marginBottom: 16 }}>📩</div>
            <h1
              style={{
                fontFamily: "Georgia,serif",
                fontSize: 24,
                color: "#2a3a4a",
                marginBottom: 8,
              }}
            >
              {tc.reporteEnviado}
            </h1>
            <p style={{ fontSize: 14, color: "#6b6b6b" }}>
              {tc.pagoRetenido}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
