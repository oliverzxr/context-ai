"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, BookOpen, Headphones, MailCheck, MessageSquareText, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { otpMaxDigits, otpMinDigits } from "@/lib/auth-policy";
import { AuthRequestError, authRequest, PasswordField, useAuthErrors, usePasswordIssue } from "./auth-form";
import { LanguageProvider, selectLanguage, useLanguage } from "./language";
import { Brand } from "./ui";
import { useThemeEnvironment } from "./theme";

type AuthView = "login" | "signup" | "confirm" | "recover" | "recovery_code" | "reset";
type AuthAction = Exclude<AuthView, "recovery_code"> | "verify_recovery" | "resend";
const authPath = (view: AuthView) => view === "confirm" ? "/auth/verify" :
  view === "recover" || view === "recovery_code" || view === "reset" ? "/auth/recovery" : "/";
const cleanCode = (value: string) => value.replace(/[^0-9]/g, "").slice(0, otpMaxDigits);

export function Entry({ enabled, signupOpen, hosted = false, initial = "login", updated = false }: {
  enabled: boolean; signupOpen: boolean; hosted?: boolean; initial?: AuthView; updated?: boolean;
}) {
  return <LanguageProvider><EntryContent enabled={enabled} signupOpen={signupOpen} hosted={hosted}
    initial={initial} updated={updated} /></LanguageProvider>;
}

function EntryContent({ enabled, signupOpen, hosted, initial, updated }: {
  enabled: boolean; signupOpen: boolean; hosted: boolean; initial: AuthView; updated: boolean;
}) {
  useThemeEnvironment();
  const router = useRouter();
  const { locale, t } = useLanguage();
  const explain = useAuthErrors();
  const explainPassword = usePasswordIssue();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [view, setView] = useState(initial);
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [unverified, setUnverified] = useState(false);
  const [notice, setNotice] = useState("");
  const [showUpdated, setShowUpdated] = useState(updated);
  const [wait, setWait] = useState<{ until: number; email?: string }>();
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!wait) return;
    const timer = window.setInterval(() => {
      const timestamp = Date.now();
      setNow(timestamp);
      if (timestamp >= wait.until) setWait(undefined);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [wait]);

  function setCooldown(seconds: number, forEmail?: string) {
    const timestamp = Date.now();
    setNow(timestamp);
    setWait({ until: timestamp + seconds * 1000, email: forEmail?.trim().toLowerCase() });
  }

  function navigate(next: AuthView) {
    if (view !== next) {
      setView(next);
      setOtp("");
      const path = authPath(next);
      if (window.location.pathname + window.location.search !== path) window.history.replaceState(null, "", path);
      requestAnimationFrame(() => headingRef.current?.focus());
    }
    setError("");
    setNotice("");
    setUnverified(false);
    setShowUpdated(false);
  }

  async function send(action: AuthAction, fields?: FormData) {
    if (busy) return;
    setError("");
    setNotice("");
    setShowUpdated(false);
    const password = fields?.get("password");
    const passwordError = action === "signup" || action === "reset" ? explainPassword(password) : undefined;
    if (passwordError) {
      setError(passwordError);
      return;
    }
    setBusy(true);
    try {
      const { next, resendAfter } = await authRequest<{ next: AuthView | "workspace"; resendAfter?: number }>({
        action, ...(action !== "reset" && { email }), ...(typeof password === "string" && { password }),
        ...(action === "signup" && hosted && { adult: fields?.get("adult") === "on" }),
        ...((action === "confirm" || action === "verify_recovery") && { code: otp }),
      });
      if (next === "workspace") {
        router.replace("/app");
        router.refresh();
        return;
      }
      navigate(next);
      if (resendAfter) {
        setCooldown(resendAfter, email);
        setNotice(t("If a code can be sent to this address, it will arrive by email.", "Se for possível enviar um código para este endereço, você o receberá por e-mail."));
      }
      if (action === "reset") setNotice(t("Password updated. Sign in again.", "Senha atualizada. Entre novamente."));
    } catch (failure) {
      if (failure instanceof AuthRequestError) {
        if (failure.retryAfter) setCooldown(failure.retryAfter);
        if (failure.message === "auth_email_unverified") setUnverified(true);
        if (failure.message === "auth_recovery_expired") navigate("recover");
      }
      setError(explain(failure));
    } finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(view === "recovery_code" ? "verify_recovery" : view, new FormData(event.currentTarget));
  }

  const dedicated = enabled && ["confirm", "recover", "recovery_code", "reset"].includes(view);
  const needsCode = view === "confirm" || view === "recovery_code";
  const remaining = wait ? Math.max(0, Math.ceil((wait.until - now) / 1000)) : 0;
  const resendWait = wait?.email && wait.email !== email.trim().toLowerCase() ? 0 : remaining;
  const paused = remaining > 0 && wait?.email === undefined;
  const duration = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`;
  const signupLabel = hosted ? t("Create a free account", "Criar conta gratuitamente") : t("Create an account", "Criar conta");
  const heading = {
    login: t("Sign in", "Entrar"), signup: signupLabel,
    confirm: t("Verify your email", "Verifique seu e-mail"),
    recover: t("Recover access", "Recuperar acesso"),
    recovery_code: t("Enter your recovery code", "Digite o código de recuperação"),
    reset: t("Set a new password", "Defina uma nova senha"),
  }[view];
  const description = {
    login: t("Access your support workspace.", "Acesse seu workspace de atendimento."),
    signup: t("Use your email to set up a private support workspace.", "Use seu e-mail para criar um workspace privado."),
    confirm: t("Enter the code from your most recent confirmation email.", "Digite o código do seu e-mail de confirmação mais recente."),
    recover: t("Enter your account email to request a recovery code.", "Informe o e-mail da conta para solicitar um código de recuperação."),
    recovery_code: t("Use the most recent code sent to your email.", "Use o código mais recente enviado ao seu e-mail."),
    reset: t("Your code was verified. You have up to five minutes to save a new password.", "Seu código foi verificado. Você tem até cinco minutos para salvar uma nova senha."),
  }[view];

  return <main className="entry-shell">
    <header className="entry-header">
      <Link href="/" className="brand" aria-label="ContextAI" onClick={dedicated ? (event) => { event.preventDefault(); navigate("login"); } : undefined}>
        <Brand /><span>ContextAI</span>
      </Link>
      <select aria-label={t("Interface language", "Idioma da interface")} value={locale}
        onChange={(event) => selectLanguage(event.target.value === "pt-BR" ? "pt-BR" : "en")}>
        <option value="en" lang="en">English</option><option value="pt-BR" lang="pt-BR">Português (BR)</option>
      </select>
    </header>
    <div className={dedicated ? "entry-grid entry-grid-dedicated" : "entry-grid"}>
      {!dedicated && <section className="entry-story" aria-labelledby="entry-title">
        <h1 id="entry-title">{t("Turn knowledge into smarter support.", "Transforme conhecimento em atendimento inteligente.")}</h1>
        <p>{t("Give your customers answers they can use, and your team the context to take over when it matters.",
          "Dê aos clientes respostas que resolvem dúvidas e à sua equipe o contexto para assumir quando necessário.")}</p>
        <ul className="entry-features">
          <li><BookOpen size={18} aria-hidden="true" />{t("Turn your documents into answers.", "Transforme seus documentos em respostas.")}</li>
          <li><MessageSquareText size={18} aria-hidden="true" />{t("Follow conversations in one inbox.", "Acompanhe as conversas em uma só caixa de entrada.")}</li>
          <li><Headphones size={18} aria-hidden="true" />{t("Hand off to your team with the history intact.", "Encaminhe à sua equipe com todo o histórico.")}</li>
        </ul>
      </section>}
      <section className="entry-access" aria-labelledby="access-title">
        {dedicated && <span className="entry-auth-icon" aria-hidden="true">{view === "reset" ? <ShieldCheck size={22} /> : <MailCheck size={22} />}</span>}
        {dedicated ?
          <h1 id="access-title" ref={headingRef} tabIndex={-1}>{heading}</h1> :
          <h2 id="access-title" ref={headingRef} tabIndex={-1}>{enabled ? heading : t("Explore ContextAI", "Explore o ContextAI")}</h2>}
        {enabled && <>
          <p className="entry-description">{description}</p>
          <form key={view} className="entry-form ai-form" onSubmit={submit} aria-busy={busy}>
            {view !== "reset" && <label>{t("Email", "E-mail")}<input type="email" name="email" autoComplete="email" required maxLength={254}
              value={email} onChange={(event) => { setEmail(event.target.value); setOtp(""); }} /></label>}
            {needsCode && <label>{t("Verification code", "Código de verificação")}
              <input name="code" className="otp-input" required pattern={`[0-9]{${otpMinDigits},${otpMaxDigits}}`}
                inputMode="numeric" autoComplete="one-time-code" value={otp}
                onChange={(event) => setOtp(cleanCode(event.target.value))}
                onPaste={(event) => { event.preventDefault(); setOtp(cleanCode(event.clipboardData.getData("text"))); }} /></label>}
            {(view === "login" || view === "signup" || view === "reset") &&
              <PasswordField label={view === "reset" ? t("New password", "Nova senha") : t("Password", "Senha")} fresh={view !== "login"}
                showRules={error !== t("Use at least 12 characters.", "Use pelo menos 12 caracteres.")} />}
            {hosted && view === "signup" && <label className="pilot-eligibility">
              <input type="checkbox" name="adult" required />
              {t("I am at least 18 years old and I am trying the professional pilot in Brazil.",
                "Tenho pelo menos 18 anos e estou experimentando o piloto profissional no Brasil.")}
            </label>}
            {error && <p className="import-error entry-feedback" role="alert">{error}</p>}
            {notice && <p className="connection-success entry-feedback" role="status">{notice}</p>}
            {showUpdated && <p className="connection-success entry-feedback" role="status">{t("Password updated. Sign in again.", "Senha atualizada. Entre novamente.")}</p>}
            <button className="button primary" disabled={busy || paused || ((view === "recover" || view === "signup") && resendWait > 0)}>
              {busy ? t("Please wait…", "Aguarde…") : view === "recover" ? t("Send recovery code", "Enviar código de recuperação") :
                needsCode ? t("Verify code", "Verificar código") : heading}
              {!busy && <ArrowRight size={16} aria-hidden="true" />}
            </button>
          </form>
          <div className="entry-options">
            {view === "login" ? <>
              {signupOpen ? <button type="button" className="library-link" onClick={() => navigate("signup")}>{signupLabel}</button> :
                <p>{t("New registration is currently unavailable.", "O cadastro de novas contas está indisponível no momento.")}</p>}
              <Link href="/auth/recovery" className="library-link">{t("Forgot your password?", "Esqueceu a senha?")}</Link>
              {unverified && <button type="button" className="library-link" onClick={() => navigate("confirm")}>{t("Continue email verification", "Continuar verificação de e-mail")}</button>}
            </> : <>
              <button type="button" className="library-link" onClick={() => navigate("login")}>{t("Back to sign in", "Voltar para o login")}</button>
              {view === "signup" && <button type="button" className="library-link" onClick={() => navigate("confirm")}>{t("I already have a code", "Já tenho um código")}</button>}
              {needsCode && <button type="button" className="library-link" disabled={busy || resendWait > 0 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)}
                onClick={() => void send(view === "confirm" ? "resend" : "recover")}>{t("Resend code", "Reenviar código")}</button>}
              {view === "reset" && <button type="button" className="library-link" onClick={() => navigate("recover")}>{t("Request another code", "Solicitar outro código")}</button>}
            </>}
          </div>
          {((resendWait > 0 && (view !== "login" || paused)) || paused) &&
            <p className="entry-countdown">{t("Try again in", "Tente novamente em")} <time>{duration}</time></p>}
        </>}
        {!dedicated && <div className="entry-demo">
          <Link href="/demo" className={`button ${enabled ? "secondary" : "primary"}`}>{t("Explore the demo", "Experimentar demonstração")}<ArrowRight size={16} aria-hidden="true" /></Link>
          <p>{t("Try extractive answers from fictional documents without an account or an AI key.",
            "Experimente respostas extrativas de documentos fictícios sem conta ou chave de IA.")}</p>
        </div>}
      </section>
    </div>
  </main>;
}
