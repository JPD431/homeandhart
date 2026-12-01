"use client";

import Link from "@/app/components/LocaleLink";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { fetchPostLoginRedirect } from "@/app/lib/post-login-redirect";
import {
  buildLoginUrl,
  getRedirectFromSearchParams,
  persistAuthRedirect,
  resolveAuthRedirect,
} from "@/app/lib/auth-redirect";
import { supabase } from "@/app/lib/supabase";
import { LEGAL_DOC_PATHS } from "@/app/lib/legal-versions";
import { useLang } from "@/app/lib/LangContext";
import { useTranslation } from "@/app/lib/i18n";
import { AuthError, AuthStatus } from "@/app/components/AuthShell";
import { authErrorMessage } from "@/app/lib/auth-errors";
import { trackEvent } from "@/app/lib/analytics";
import { MIN_PASSWORD_LENGTH } from "@/app/lib/password-policy";
import {
  validateProviderRegistration,
  validateRequiredRegistrationConsents,
} from "@/app/lib/registration-consents";
import { isValidSpanishNifCif } from "@/app/lib/nif-cif";

const PRIMARY = "#1d4f91";
const DARK = "#163a6b";
const WARM = "#f7f5f2";
const BORDER = "#e8e4de";
const LIGHT = "#e8f0fb";

const inputStyle = {
  width: "100%",
  background: WARM,
  border: `1px solid ${BORDER}`,
  borderRadius: 6,
  padding: "10px 12px",
  fontSize: 13,
  color: "#1a1a1a",
  outline: "none",
};

const labelStyle = {
  display: "block",
  fontSize: 8,
  textTransform: "uppercase",
  letterSpacing: "0.08em",
  color: "#6b6b6b",
  marginBottom: 6,
  fontWeight: 600,
};

function AuthShell({ children }) {
  const { lang } = useLang();
  const t = useTranslation(lang);

  return (
    <div style={{ minHeight: "100vh", background: WARM, fontFamily: "sans-serif" }}>
      {/* MINI NAV */}
      <header
        style={{
          height: 57,
          display: "flex",
          alignItems: "center",
          padding: "0 24px",
          borderBottom: `1px solid ${BORDER}`,
          background: WARM,
        }}
      >
        <Link href="/" style={{ lineHeight: 1.2, textDecoration: "none" }}>
          <span
            style={{
              fontFamily: "Georgia, serif",
              fontSize: 18,
              color: "#1a1a1a",
              fontWeight: 600,
            }}
          >
            Home<span style={{ fontStyle: "italic", color: PRIMARY }}>&</span>Heart
          </span>
          <span style={{ display: "block", fontSize: 10, color: "#6b6b6b", marginTop: 2 }}>
            {t.registro.slogan}
          </span>
        </Link>
      </header>

      {/* LAYOUT */}
      <main
        id="contenido"
        tabIndex={-1}
        style={{ display: "flex", minHeight: "calc(100vh - 57px)" }}
      >
        {/* LADO AZUL — solo desktop */}
        <div
          className="hidden md:flex"
          style={{
            flex: 1,
            background: `linear-gradient(160deg, ${PRIMARY} 0%, ${DARK} 100%)`,
            flexDirection: "column",
            justifyContent: "flex-start",
            overflow: "hidden",
            position: "relative",
          }}
        >
          <div
            aria-hidden
            style={{
              position: "absolute",
              top: -80,
              right: -80,
              width: 280,
              height: 280,
              borderRadius: "50%",
              background: "rgba(255,255,255,0.05)",
            }}
          />
          <div
            aria-hidden
            style={{
              position: "absolute",
              bottom: 40,
              left: -40,
              width: 140,
              height: 140,
              borderRadius: "50%",
              background: "rgba(255,255,255,0.05)",
            }}
          />

          <img
            src="/logoo1.png"
            alt="Home&Heart"
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: 160,
              height: 160,
              objectFit: "contain",
              zIndex: 2,
            }}
          />

          <div style={{ position: "relative", zIndex: 3, padding: "160px 32px 40px", maxWidth: 380 }}>
            <p
              style={{
                fontSize: 9,
                textTransform: "uppercase",
                letterSpacing: "0.14em",
                color: "rgba(255, 255, 255, 0.88)",
                marginBottom: 10,
                fontWeight: 600,
              }}
            >
              {t.registro.uneteTitulo}
            </p>
            <h2
              style={{
                fontFamily: "Georgia, serif",
                fontSize: 22,
                fontWeight: 300,
                color: "#fff",
                lineHeight: 1.45,
                margin: 0,
              }}
            >
              {t.registro.heroTitulo}{" "}
              <em style={{ color: "rgba(255, 255, 255, 0.88)", fontStyle: "italic" }}>
                {t.registro.heroEmphasis}
              </em>
            </h2>
            <p
              style={{
                fontSize: 11,
                color: "rgba(255, 255, 255, 0.88)",
                lineHeight: 1.7,
                marginTop: 14,
              }}
            >
              {t.registro.heroDesc}
            </p>

            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 20,
                marginTop: 32,
              }}
            >
              {[t.registro.pill1, t.registro.pill2, t.registro.pill3].map((label) => (
                <div key={label}>
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 500,
                      color: "#fff",
                      letterSpacing: "0.02em",
                    }}
                  >
                    {label}
                  </div>
                </div>
              ))}
            </div>

            <div
              style={{
                marginTop: 36,
                background: "rgba(255,255,255,0.08)",
                border: "1px solid rgba(255,255,255,0.1)",
                borderRadius: 8,
                padding: "16px 18px",
              }}
            >
              <p
                style={{
                  margin: 0,
                  fontSize: 12,
                  color: "rgba(255, 255, 255, 0.88)",
                  lineHeight: 1.6,
                }}
              >
                {t.registro.garantiaDesc}
              </p>
            </div>
          </div>
        </div>

        {/* FORMULARIO — ocupa todo en móvil, mitad en desktop */}
        <div style={{ flex: 1, padding: "32px 24px", background: "#fff", overflowY: "auto" }}>
          <div style={{ maxWidth: 420, margin: "0 auto", paddingBottom: 60 }}>{children}</div>
        </div>
      </main>
    </div>
  );
}

function ConsentCheckbox({
  id,
  checked,
  onChange,
  children,
  required = false,
  errorField = "",
}) {
  return (
    <label
      htmlFor={id}
      className="flex min-h-[44px] cursor-pointer items-start gap-3"
    >
      <input
        type="checkbox"
        id={id}
        aria-required={required ? "true" : undefined}
        aria-describedby={
          required && errorField === "terminos" ? "registro-error" : undefined
        }
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 h-5 w-5 shrink-0 cursor-pointer"
        required={required}
      />
      <span style={{ fontSize: 11, color: "#666", lineHeight: 1.6 }}>
        {children}
      </span>
    </label>
  );
}

function RegistroForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const refCode = searchParams.get("ref")?.trim() || null;
  const roleParam = searchParams.get("role");
  const emailParam = searchParams.get("email")?.trim() || null;

  const { lang } = useLang();
  const t = useTranslation(lang);

  const [nombre, setNombre] = useState("");
  const [apellido, setApellido] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [role, setRole] = useState("cliente");
  const [error, setError] = useState("");
  const [errorField, setErrorField] = useState("");
  const [loading, setLoading] = useState(false);
  const [mayorEdad, setMayorEdad] = useState(false);
  const [terminosCancelaciones, setTerminosCancelaciones] = useState(false);
  const [privacidad, setPrivacidad] = useState(false);
  const [intermediacion, setIntermediacion] = useState(false);
  const [marketingEmail, setMarketingEmail] = useState(false);
  const [autorizacionPublicidad, setAutorizacionPublicidad] = useState(false);
  const [tipoProveedor, setTipoProveedor] = useState("");
  const [nifCif, setNifCif] = useState("");
  const [veracidadNormativa, setVeracidadNormativa] = useState(false);
  const [stripeConnect, setStripeConnect] = useState(false);
  const [responsabilidadFiscal, setResponsabilidadFiscal] = useState(false);
  const [mensajeVerificacion, setMensajeVerificacion] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendMessage, setResendMessage] = useState("");
  const [codigoInvitacion, setCodigoInvitacion] = useState(refCode || "");
  const [mostrarCodigoInvitacion, setMostrarCodigoInvitacion] = useState(!!refCode);

  const roles = [
    {
      id: "cliente",
      emoji: "👨‍👩‍👧",
      title: t.registro.rolFamiliaTitle,
      subtitle: t.registro.rolFamiliaSubtitle,
    },
    {
      id: "proveedor",
      emoji: "⭐",
      title: t.registro.rolProveedorTitle,
      subtitle: t.registro.rolProveedorSubtitle,
    },
  ];

  useEffect(() => {
    if (roleParam === "proveedor") setRole("proveedor");
  }, [roleParam]);

  useEffect(() => {
    if (emailParam) setEmail(emailParam);
  }, [emailParam]);

  useEffect(() => {
    const intended = getRedirectFromSearchParams(searchParams);
    if (intended) persistAuthRedirect(intended);
  }, [searchParams]);

  const intendedRedirect = getRedirectFromSearchParams(searchParams);
  const loginHref = buildLoginUrl(intendedRedirect);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setErrorField("");

    if (password !== confirmPassword) {
      setError(t.registro.errorContrasenas);
      setErrorField("confirmPassword");
      return;
    }

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(t.registro.errorContrasenaCorta);
      setErrorField("password");
      return;
    }

    const consents = {
      mayor_edad: mayorEdad,
      terminos_cancelaciones: terminosCancelaciones,
      privacidad,
      intermediacion,
      marketing_email: marketingEmail,
      autorizacion_publicidad: autorizacionPublicidad,
      veracidad_normativa: veracidadNormativa,
      stripe_connect: stripeConnect,
      responsabilidad_fiscal: responsabilidadFiscal,
    };
    const consentCheck = validateRequiredRegistrationConsents(consents);
    if (!consentCheck.ok) {
      setError(t.registro.errorTerminos);
      setErrorField("terminos");
      return;
    }

    const providerCheck = validateProviderRegistration({
      role,
      tipo_proveedor: tipoProveedor,
      nif_cif: nifCif,
      ...consents,
    });
    if (!providerCheck.ok) {
      setError(
        providerCheck.missing?.includes("nif_cif") &&
          tipoProveedor === "profesional" &&
          nifCif.trim()
          ? t.registro.errorNifCif
          : t.registro.errorProveedor,
      );
      setErrorField(
        providerCheck.missing?.includes("nif_cif") ? "nifCif" : "proveedor",
      );
      return;
    }

    const codigoTrim = codigoInvitacion.trim();
    if (codigoTrim) {
      const response = await fetch("/api/referidos/validar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codigo: codigoTrim }),
      });

      const { valid } = await response.json();

      if (!valid) {
        setError(t.registro.errorCodigo);
        setErrorField("codigoInvitacion");
        return;
      }
    }

    setLoading(true);

    const intended = getRedirectFromSearchParams(searchParams);
    if (intended) persistAuthRedirect(intended);

    // Con plantilla token_hash el enlace va en Supabase; emailRedirectTo
    // sigue útil si la plantilla usa {{ .ConfirmationURL }} (fallback).
    const emailRedirectTo = `${(process.env.NEXT_PUBLIC_URL || window.location.origin).replace(/\/$/, "")}/api/auth/callback`;

    // Registro vía API: valida casillas obligatorias e inyecta IP de servidor.
    const registerRes = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        password,
        nombre,
        apellido,
        role,
        codigo_referido: codigoTrim || null,
        emailRedirectTo,
        ...consents,
        tipo_proveedor: role === "proveedor" ? tipoProveedor : null,
        nif_cif:
          role === "proveedor" && tipoProveedor === "profesional" ? nifCif : null,
      }),
    });

    const registerData = await registerRes.json().catch(() => ({}));

    if (!registerRes.ok) {
      setLoading(false);
      setError(
        authErrorMessage(
          {
            message: registerData.error,
            code: registerData.code,
            status: registerRes.status,
          },
          t,
        ) ||
          registerData.error ||
          t.registro.errorTerminos,
      );
      if (registerRes.status === 400 && registerData.missing) {
        setErrorField("terminos");
      }
      return;
    }

    if (registerData.user) {
      trackEvent("sign_up", { method: "email" });
    }

    // Si el servidor devolvió sesión (auto-confirm), sincronizar cliente Supabase.
    if (registerData.session?.access_token && registerData.session?.refresh_token) {
      try {
        await supabase.auth.setSession({
          access_token: registerData.session.access_token,
          refresh_token: registerData.session.refresh_token,
        });
      } catch {
        /* ConsentGate / callback cubren el fallo */
      }
    }

    setLoading(false);

    if (
      registerData.needs_email_confirmation ||
      (registerData.user && !registerData.user.email_confirmed_at && !registerData.session)
    ) {
      setMensajeVerificacion(true);
      return;
    }

    if (registerData.user) {
      const redirectTo = await resolveAuthRedirect(
        searchParams,
        fetchPostLoginRedirect,
      );
      router.push(redirectTo);
      return;
    }

    router.push("/completar-perfil");
  }

  async function handleResendEmail() {
    setResendLoading(true);
    setResendMessage("");
    setError("");

    const emailRedirectTo = `${(process.env.NEXT_PUBLIC_URL || window.location.origin).replace(/\/$/, "")}/api/auth/callback`;

    const { error: resendError } = await supabase.auth.resend({
      type: "signup",
      email,
      options: {
        emailRedirectTo,
      },
    });

    setResendLoading(false);

    if (resendError) {
      setError(authErrorMessage(resendError, t));
      return;
    }

    setResendMessage(t.registro.reenviado);
  }

  const providerReady =
    role !== "proveedor" ||
    (Boolean(tipoProveedor) &&
      veracidadNormativa &&
      stripeConnect &&
      responsabilidadFiscal &&
      (tipoProveedor !== "profesional" || isValidSpanishNifCif(nifCif)));
  const canSubmit =
    !loading &&
    mayorEdad &&
    terminosCancelaciones &&
    privacidad &&
    intermediacion &&
    providerReady;

  if (mensajeVerificacion) {
    return (
      <AuthShell>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>✉️</div>
          <h1
            style={{
              fontFamily: "Georgia, serif",
              fontSize: 20,
              fontWeight: 300,
              color: "#1a1a1a",
              margin: 0,
            }}
          >
            {t.registro.verificacionTitulo}
          </h1>
          <p style={{ fontSize: 12, color: "#6b6b6b", marginTop: 12, lineHeight: 1.7 }}>
            {t.registro.verificacionDesc(email).split(email).map((part, i, arr) =>
              i < arr.length - 1 ? (
                <span key={i}>
                  {part}
                  <strong style={{ color: "#1a1a1a" }}>{email}</strong>
                </span>
              ) : (
                <span key={i}>{part}</span>
              )
            )}
          </p>
          <p style={{ fontSize: 11, color: "#6b6b6b", marginTop: 12 }}>
            {t.registro.verificacionSpam}
          </p>
          {error && (
            <AuthError id="registro-error" style={{ marginTop: 16 }}>
              {error}
            </AuthError>
          )}
          {resendMessage && (
            <AuthStatus style={{ marginTop: 16 }}>{resendMessage}</AuthStatus>
          )}
          <button
            type="button"
            onClick={handleResendEmail}
            disabled={resendLoading}
            className="min-h-[44px]"
            style={{
              marginTop: 24,
              width: "100%",
              background: PRIMARY,
              color: "#fff",
              border: "none",
              borderRadius: 6,
              padding: "12px 16px",
              fontSize: 13,
              fontWeight: 500,
              cursor: resendLoading ? "wait" : "pointer",
              opacity: resendLoading ? 0.7 : 1,
            }}
          >
            {resendLoading ? t.registro.reenviando : t.registro.reenviar}
          </button>
          <Link
            href="/"
            style={{
              display: "inline-block",
              marginTop: 16,
              fontSize: 12,
              color: PRIMARY,
              textDecoration: "none",
            }}
          >
            {t.registro.volverInicio}
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <h1
        style={{
          fontFamily: "Georgia, serif",
          fontSize: 20,
          fontWeight: 300,
          color: "#1a1a1a",
          margin: 0,
        }}
      >
        {t.registro.formTitulo}
      </h1>
      <p style={{ fontSize: 12, color: "#6b6b6b", marginTop: 6 }}>
        {t.registro.formSubtitulo}
      </p>

      <form
        onSubmit={handleSubmit}
        onChange={() => {
          if (error) {
            setError("");
            setErrorField("");
          }
        }}
        style={{ marginTop: 24 }}
      >
        <div className="mb-4 grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {roles.map((option) => {
            const isSelected = role === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => {
                  setRole(option.id);
                  setError("");
                  setErrorField("");
                }}
                className="min-h-[44px] text-left"
                style={{
                  padding: "12px 14px",
                  borderRadius: 8,
                  border: `2px solid ${isSelected ? PRIMARY : BORDER}`,
                  background: isSelected ? LIGHT : "#fff",
                  cursor: "pointer",
                }}
              >
                <span style={{ fontSize: 16 }}>{option.emoji}</span>
                <span
                  style={{
                    display: "block",
                    fontSize: 11,
                    fontWeight: 600,
                    color: isSelected ? PRIMARY : "#1a1a1a",
                    marginTop: 6,
                  }}
                >
                  {option.title}
                </span>
                <span
                  style={{
                    display: "block",
                    fontSize: 10,
                    color: "#6b6b6b",
                    marginTop: 2,
                  }}
                >
                  · {option.subtitle}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label htmlFor="nombre" style={labelStyle}>
              {t.registro.labelNombre}
            </label>
            <input
              id="nombre"
              type="text"
              autoComplete="given-name"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              className="min-h-[44px]"
              style={inputStyle}
            />
          </div>
          <div>
            <label htmlFor="apellido" style={labelStyle}>
              {t.registro.labelApellido}
            </label>
            <input
              id="apellido"
              type="text"
              autoComplete="family-name"
              value={apellido}
              onChange={(e) => setApellido(e.target.value)}
              className="min-h-[44px]"
              style={inputStyle}
            />
          </div>
        </div>

        <div style={{ marginBottom: 16 }}>
          <label htmlFor="email" style={labelStyle}>
            Email
          </label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            aria-required="true"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="min-h-[44px]"
            style={inputStyle}
          />
        </div>

        <div style={{ marginBottom: 16 }}>
          <label htmlFor="password" style={labelStyle}>
            {t.registro.labelContrasena}
          </label>
          <input
            id="password"
            type="password"
            required
            minLength={MIN_PASSWORD_LENGTH}
            aria-required="true"
            aria-invalid={errorField === "password" ? "true" : undefined}
            aria-describedby={
              errorField === "password" ? "registro-error password-hint" : "password-hint"
            }
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-[44px]"
            style={inputStyle}
          />
          <p id="password-hint" style={{ fontSize: 12, color: "#6b6b6b", marginTop: 6 }}>
            {t.registro.contrasenaHint}
          </p>
        </div>

        <div style={{ marginBottom: 16 }}>
          <label htmlFor="confirmPassword" style={labelStyle}>
            {t.registro.labelConfirmarContrasena}
          </label>
          <input
            id="confirmPassword"
            type="password"
            required
            aria-required="true"
            aria-invalid={errorField === "confirmPassword" ? "true" : undefined}
            aria-describedby={
              errorField === "confirmPassword" ? "registro-error" : undefined
            }
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="min-h-[44px]"
            style={inputStyle}
          />
        </div>

        <div style={{ marginBottom: 16 }}>
          {!mostrarCodigoInvitacion ? (
            <button
              type="button"
              onClick={() => setMostrarCodigoInvitacion(true)}
              className="min-h-[44px]"
              style={{
                background: "none",
                border: "none",
                padding: "0 4px",
                fontSize: 10,
                color: PRIMARY,
                cursor: "pointer",
              }}
            >
              {t.registro.codigoBtn}
            </button>
          ) : (
            <div>
              <label htmlFor="codigoInvitacion" style={labelStyle}>
                {t.registro.labelCodigo}
              </label>
              <div style={{ position: "relative" }}>
                <span
                  style={{
                    position: "absolute",
                    left: 12,
                    top: "50%",
                    transform: "translateY(-50%)",
                    fontSize: 14,
                  }}
                >
                  🎁
                </span>
                <input
                  id="codigoInvitacion"
                  type="text"
                  aria-invalid={errorField === "codigoInvitacion" ? "true" : undefined}
                  aria-describedby={
                    errorField === "codigoInvitacion" ? "registro-error" : undefined
                  }
                  value={codigoInvitacion}
                  onChange={(e) => setCodigoInvitacion(e.target.value)}
                  placeholder="Ej: HH-MARIA3"
                  className="min-h-[44px]"
                  style={{ ...inputStyle, paddingLeft: 36 }}
                />
              </div>
              {refCode && codigoInvitacion.trim() === refCode && (
                <p
                  style={{
                    marginTop: 8,
                    padding: "8px 12px",
                    borderRadius: 6,
                    background: "#e6f4f0",
                    fontSize: 10,
                    color: "#0e7a5c",
                    fontWeight: 500,
                  }}
                >
                  {t.registro.codigoAplicado}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="mb-5 flex flex-col gap-3">
          <ConsentCheckbox
            id="mayor-edad"
            checked={mayorEdad}
            onChange={setMayorEdad}
            required
            errorField={errorField}
          >
            {t.registro.consentMayorEdad}
          </ConsentCheckbox>

          <ConsentCheckbox
            id="terminos-cancelaciones"
            checked={terminosCancelaciones}
            onChange={setTerminosCancelaciones}
            required
            errorField={errorField}
          >
            {t.registro.consentTerminosA}
            <Link
              href={LEGAL_DOC_PATHS.terminos}
              target="_blank"
              style={{ color: PRIMARY, textDecoration: "underline" }}
            >
              {t.registro.consentTerminosLink}
            </Link>
            {t.registro.consentTerminosB}
            <Link
              href={LEGAL_DOC_PATHS.cancelaciones}
              target="_blank"
              style={{ color: PRIMARY, textDecoration: "underline" }}
            >
              {t.registro.consentCancelacionesLink}
            </Link>
            {t.registro.consentTerminosC}
          </ConsentCheckbox>

          <ConsentCheckbox
            id="privacidad"
            checked={privacidad}
            onChange={setPrivacidad}
            required
            errorField={errorField}
          >
            {t.registro.consentPrivacidadA}
            <Link
              href={LEGAL_DOC_PATHS.privacidad}
              target="_blank"
              style={{ color: PRIMARY, textDecoration: "underline" }}
            >
              {t.registro.consentPrivacidadLink}
            </Link>
            {t.registro.consentPrivacidadB}
          </ConsentCheckbox>

          <ConsentCheckbox
            id="intermediacion"
            checked={intermediacion}
            onChange={setIntermediacion}
            required
            errorField={errorField}
          >
            {t.registro.consentIntermediacion}
          </ConsentCheckbox>

          <ConsentCheckbox
            id="marketing-email"
            checked={marketingEmail}
            onChange={setMarketingEmail}
          >
            {t.registro.consentMarketingEmail}
          </ConsentCheckbox>

          <ConsentCheckbox
            id="autorizacion-publicidad"
            checked={autorizacionPublicidad}
            onChange={setAutorizacionPublicidad}
          >
            {t.registro.consentAutorizacionPublicidad}
          </ConsentCheckbox>
        </div>

        {role === "proveedor" && (
          <div
            className="mb-5 flex flex-col gap-3 rounded-xl border p-4"
            style={{ borderColor: BORDER, background: WARM }}
          >
            <p
              style={{
                fontSize: 8,
                textTransform: "uppercase",
                letterSpacing: "0.08em",
                color: "#6b6b6b",
                fontWeight: 600,
                margin: 0,
              }}
            >
              {t.registro.tipoProveedorTitulo}
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              {[
                { id: "particular", label: t.registro.tipoParticular },
                { id: "profesional", label: t.registro.tipoProfesional },
              ].map((opt) => {
                const selected = tipoProveedor === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setTipoProveedor(opt.id);
                      if (opt.id !== "profesional") setNifCif("");
                    }}
                    className="min-h-[44px] flex-1 rounded-lg px-3 py-2 text-left text-sm font-medium"
                    style={{
                      border: `1px solid ${selected ? PRIMARY : BORDER}`,
                      background: selected ? LIGHT : "#fff",
                      color: selected ? PRIMARY : "#1a1a1a",
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {tipoProveedor === "profesional" && (
              <div>
                <label htmlFor="nif-cif" style={labelStyle}>
                  {t.registro.labelNifCif}
                </label>
                <input
                  id="nif-cif"
                  type="text"
                  autoComplete="off"
                  value={nifCif}
                  onChange={(e) => setNifCif(e.target.value)}
                  placeholder={t.registro.placeholderNifCif}
                  aria-invalid={errorField === "nifCif" ? "true" : undefined}
                  aria-describedby={
                    errorField === "nifCif" ? "registro-error" : undefined
                  }
                  className="min-h-[44px]"
                  style={inputStyle}
                  required
                />
              </div>
            )}

            <ConsentCheckbox
              id="veracidad-normativa"
              checked={veracidadNormativa}
              onChange={setVeracidadNormativa}
              required
              errorField={errorField === "proveedor" ? "terminos" : ""}
            >
              {t.registro.consentVeracidadNormativa}
            </ConsentCheckbox>
            <ConsentCheckbox
              id="stripe-connect"
              checked={stripeConnect}
              onChange={setStripeConnect}
              required
              errorField={errorField === "proveedor" ? "terminos" : ""}
            >
              {t.registro.consentStripeConnect}
            </ConsentCheckbox>
            <ConsentCheckbox
              id="responsabilidad-fiscal"
              checked={responsabilidadFiscal}
              onChange={setResponsabilidadFiscal}
              required
              errorField={errorField === "proveedor" ? "terminos" : ""}
            >
              {t.registro.consentResponsabilidadFiscal}
            </ConsentCheckbox>

            <p
              style={{
                margin: 0,
                fontSize: 11,
                lineHeight: 1.6,
                color: "#5c5c5c",
              }}
            >
              {t.registro.avisoComisionProveedor}
            </p>
          </div>
        )}

        {error && (
          <AuthError id="registro-error" style={{ marginBottom: 16 }}>
            {error}
          </AuthError>
        )}

        <button
          type="submit"
          disabled={!canSubmit}
          className="min-h-[44px]"
          style={{
            width: "100%",
            background: canSubmit ? PRIMARY : "#9ca3af",
            color: "#fff",
            border: "none",
            borderRadius: 6,
            padding: "12px 16px",
            fontSize: 13,
            fontWeight: 500,
            cursor: canSubmit ? "pointer" : "not-allowed",
          }}
        >
          {loading ? t.registro.creando : t.registro.crearBtn}
        </button>

        <p
          style={{
            fontSize: 12,
            color: "#6b6b6b",
            textAlign: "center",
            marginTop: 20,
          }}
        >
          {t.registro.yaTienesCuenta}{" "}
          <Link href={loginHref} style={{ color: PRIMARY, textDecoration: "underline" }}>
            {t.registro.iniciarSesion}
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

export default function RegistroPage() {
  const { lang } = useLang();
  const t = useTranslation(lang);

  return (
    <Suspense
      fallback={
        <div
          className="flex min-h-screen items-center justify-center font-sans"
          style={{ background: WARM }}
        >
          <p style={{ fontSize: 12, color: "#6b6b6b" }}>{t.registro.cargando}</p>
        </div>
      }
    >
      <RegistroForm />
    </Suspense>
  );
}
