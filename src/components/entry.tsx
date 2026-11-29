"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, BookOpen, CircleHelp, Headphones, LockKeyhole, MessageSquareText } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { LanguageProvider, selectLanguage, useLanguage } from "./language";
import { Brand } from "./ui";
import { useThemeEnvironment } from "./theme";

type AuthView = "login" | "signup" | "confirm" | "recover" | "reset";

async function authRequest<T>(body?: object): Promise<T> {
  const response = await fetch(body ? "/api/auth" : "/api/auth/account", {
    cache: "no-store", method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.code ?? "auth_unavailable");
  return result;
}

function useAuthErrors() {
  const { t } = useLanguage();
  return (error: unknown) => {
    const code = error instanceof Error ? error.message : "";
    if (code === "auth_rate_limited" || code === "rate_limited") return t("Too many attempts. Try again in a few minutes.", "Muitas tentativas. Tente novamente em alguns minutos.");
    if (code === "auth_email_unverified") return t("Verify your email before signing in.", "Verifique seu e-mail antes de entrar.");
    if (code === "auth_code_invalid") return t("The code expired or is invalid. Request a new one.", "O código expirou ou é inválido. Solicite outro.");
    if (code === "auth_mail_unavailable") return t("This instance cannot send email to that address.", "Esta instância não pode enviar e-mail para esse endereço.");
    if (code === "auth_delete_pending") return t("Workspace data was erased. Retry to finish deleting your account.", "Os dados do workspace foram excluídos. Tente novamente para concluir a exclusão da conta.");
    if (code === "auth_confirmation_mismatch") return t("Enter the email address of this account.", "Digite o e-mail desta conta.");
    if (code === "invalid_input" || code === "auth_password_rejected") return t("Check the fields. New passwords must have at least 12 characters and at most 72 bytes.", "Revise os campos. A nova senha deve ter pelo menos 12 caracteres e no máximo 72 bytes.");
    if (code === "auth_rejected") return t("Check your email, password or code and try again.", "Confira o e-mail, a senha ou o código e tente novamente.");
    return t("The account service is temporarily unavailable.", "O serviço de contas está temporariamente indisponível.");
  };
}

export function Entry({ enabled, initial = "login" }: { enabled: boolean; initial?: AuthView }) {
  return <LanguageProvider><EntryContent enabled={enabled} initial={initial} /></LanguageProvider>;
}

function EntryContent({ enabled, initial }: { enabled: boolean; initial: AuthView }) {
  useThemeEnvironment();
  const router = useRouter();
  const { locale, t } = useLanguage();
  const explain = useAuthErrors();
  const [view, setView] = useState(initial);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function navigate(next: AuthView) {
    setView(next);
    setError("");
    setNotice("");
  }

  async function send(action: AuthView | "resend", fields?: FormData) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { next } = await authRequest<{ next: AuthView | "workspace" }>({
        action, email, ...(fields?.has("password") && { password: fields.get("password") }),
        ...(fields?.has("code") && { code: fields.get("code") }),
      });
      if (next === "workspace") {
        router.replace("/app");
        router.refresh();
        return;
      }
      setView(next);
      if (next === "confirm" || next === "reset") setNotice(t(
        "Check your email for a code. Delivery can take a few minutes.", "Confira o código no seu e-mail. O envio pode levar alguns minutos."));
      if (action === "reset") setNotice(t("Password updated. Sign in again.", "Senha atualizada. Entre novamente."));
    } catch (failure) {
      setError(explain(failure));
    } finally { setBusy(false); }
  }
  const codeNeeded = view === "confirm" || view === "reset";
  const passwordNeeded = view === "login" || view === "signup" || view === "reset";
  const heading = {
    login: t("Sign in", "Entrar"), signup: t("Create an account", "Criar conta"), confirm: t("Verify your email", "Verificar e-mail"),
    recover: t("Recover access", "Recuperar acesso"), reset: t("Set a new password", "Definir nova senha"),
  }[view];

  return <main className="entry-shell">
    <header className="entry-header"><Link href="/" className="brand" aria-label="ContextAI"><Brand /><span>ContextAI</span></Link>
      <select aria-label={t("Interface language", "Idioma da interface")} value={locale}
        onChange={(event) => selectLanguage(event.target.value === "pt-BR" ? "pt-BR" : "en")}>
        <option value="en">English</option><option value="pt-BR">Português (BR)</option>
      </select>
    </header>
    <div className="entry-grid">
      <section className="entry-story" aria-labelledby="entry-title">
        <h1 id="entry-title">{t("Support that shows its work.", "Atendimento com evidências.")}</h1>
        <p>{t("ContextAI connects your support inbox to a knowledge base. Gemini can answer from your documents using your own key. Operators can take over whenever a conversation needs a person.",
          "O ContextAI conecta o Inbox de atendimento à sua base de conhecimento. O Gemini usa sua própria chave para responder com base nos documentos. Um atendente pode assumir a conversa a qualquer momento.")}</p>
        <div className="entry-example">
          <div><span className="entry-example-icon"><MessageSquareText size={19} aria-hidden="true" /></span><div>
            <strong>{t("Example from a fictional store", "Exemplo de uma loja fictícia")}</strong>
            <p>{t("The return window is 30 days after delivery.", "O prazo é de 30 dias após a entrega.")}</p>
          </div></div>
          <div><span className="entry-example-icon"><BookOpen size={19} aria-hidden="true" /></span><div>
            <strong>{t("Returns and exchanges", "Trocas e devoluções")}</strong><p>{t("Fictional source · Fieldwork Supply", "Fonte fictícia · Fieldwork Supply")}</p>
          </div></div>
          <div><span className="entry-example-icon"><Headphones size={19} aria-hidden="true" /></span><div>
            <strong>{t("Human handoff", "Encaminhamento humano")}</strong><p>{t("Step in when the knowledge base has no answer.", "Assuma a conversa quando a base não tiver a resposta.")}</p>
          </div></div>
        </div>
      </section>
      <section className="entry-access" aria-labelledby="access-title">
        <h2 id="access-title">{heading}</h2>
        {enabled ? <>
          <form key={view} className="entry-form ai-form" onSubmit={(event) => {
            event.preventDefault();
            void send(view, new FormData(event.currentTarget));
          }}>
            <label>{t("Email", "E-mail")}<input type="email" name="email" autoComplete="email" required maxLength={254}
              value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            {codeNeeded && <label>{t("Verification code", "Código de verificação")}<input name="code" required pattern="[0-9]{6,10}" maxLength={10}
              inputMode="numeric" autoComplete="one-time-code" /></label>}
            {passwordNeeded && <label>{view === "reset" ? t("New password", "Nova senha") : t("Password", "Senha")}
              <input type="password" name="password" required minLength={view === "login" ? undefined : 12} maxLength={72}
                autoComplete={view === "login" ? "current-password" : "new-password"} /></label>}
            <button className="button primary" disabled={busy}>{busy ? t("Please wait…", "Aguarde…") : view === "recover" ? t("Send recovery code", "Enviar código de recuperação") : heading}
              {!busy && <ArrowRight size={16} aria-hidden="true" />}</button>
          </form>
          {error && <p className="import-error" role="alert">{error}</p>}
          {notice && <p className="connection-success" role="status">{notice}</p>}
          <div className="entry-options">
            {view === "login" ? <>
              <button type="button" className="library-link" onClick={() => navigate("signup")}>{t("Create an account", "Criar conta")}</button>
              <button type="button" className="library-link" onClick={() => navigate("recover")}>{t("Forgot your password?", "Esqueceu a senha?")}</button>
              <button type="button" className="library-link" onClick={() => navigate("confirm")}>{t("Verify email", "Verificar e-mail")}</button>
            </> : <>
              <button type="button" className="library-link" onClick={() => navigate("login")}>{t("Back to sign in", "Voltar para o login")}</button>
              {view === "confirm" && <button type="button" className="library-link" disabled={busy || !email.includes("@")}
                onClick={() => void send("resend")}>{t("Resend code", "Reenviar código")}</button>}
              {view === "reset" && <button type="button" className="library-link" onClick={() => navigate("recover")}>{t("Request another code", "Solicitar outro código")}</button>}
            </>}
          </div>
        </> : <p className="entry-unavailable"><LockKeyhole size={17} aria-hidden="true" />
          {t("Private accounts are unavailable on this instance.", "As contas privadas estão indisponíveis nesta instância.")}</p>}
        <div className="entry-demo">
          <Link href="/demo" className={`button ${enabled ? "secondary" : "primary"}`}>{t("Explore the demo", "Experimentar demonstração")}<ArrowRight size={16} aria-hidden="true" /></Link>
          <p>{t("Explore fictional conversations without creating an account.", "Explore conversas fictícias sem criar conta.")}</p>
        </div>
      </section>
    </div>
  </main>;
}

export function AccountSettings() {
  return <LanguageProvider><AccountContent /></LanguageProvider>;
}

function AccountContent() {
  useThemeEnvironment();
  const router = useRouter();
  const { t } = useLanguage();
  const explain = useAuthErrors();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    let active = true;
    authRequest<{ email: string }>().then((result) => {
      if (active) setEmail(result.email);
    }).catch(() => { if (active) setError("auth_unavailable"); });
    return () => { active = false; };
  }, []);

  async function submit(action: "logout" | "delete", event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const fields = event && new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await authRequest({ action, ...(fields && { password: fields.get("password"), confirmation: fields.get("confirmation") }) });
      router.replace("/");
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "auth_unavailable");
    } finally { setBusy(false); }
  }
  return <main className="account-shell">
    <Link href="/app" className="library-link">{t("Back to workspace", "Voltar ao workspace")}</Link>
    <h1>{t("Account", "Conta")}</h1>
    <section className="view-panel account-panel">
      <div className="view-heading"><div><h2>{t("Sign-in and security", "Acesso e segurança")}</h2>
        <p>{email || t("Loading account…", "Carregando conta…")}</p></div><LockKeyhole size={18} aria-hidden="true" /></div>
      <div className="account-actions"><button className="button secondary" type="button" disabled={busy} onClick={() => void submit("logout")}>{t("Sign out", "Sair")}</button>
        <Link href="/?view=recover" className="button secondary">{t("Reset password", "Redefinir senha")}</Link>
        <button className="button danger" type="button" disabled={busy || !email} onClick={() => {
          setError("");
          setDeleteOpen(true);
          dialog.current?.showModal();
        }}>{t("Delete account", "Excluir conta")}</button></div>
    </section>
    {error && !deleteOpen && <p role="alert" className="import-error">{explain(new Error(error))}</p>}
    <dialog ref={dialog} className="dialog" aria-labelledby="delete-title" onClose={() => { setDeleteOpen(false); setError(""); }}>
      <div className="dialog-body"><CircleHelp size={22} aria-hidden="true" />
        <h2 id="delete-title">{t("Permanently delete this account?", "Excluir esta conta permanentemente?")}</h2>
        <p>{t("This removes your private workspace, documents, conversations and Gemini credential.",
          "Isso remove seu workspace privado, documentos, conversas e a credencial Gemini.")}</p>
        <form className="ai-form account-delete" onSubmit={(event) => void submit("delete", event)}>
          <label>{t("Confirm your email", "Confirme seu e-mail")}<input name="confirmation" type="email" required autoComplete="email" /></label>
          <label>{t("Current password", "Senha atual")}<input name="password" type="password" required autoComplete="current-password" /></label>
          {error && <p className="import-error" role="alert">{explain(new Error(error))}</p>}
          <div className="dialog-actions">
            <button className="button secondary" type="button" onClick={() => dialog.current?.close()} disabled={busy}>{t("Cancel", "Cancelar")}</button>
            <button className="button danger" disabled={busy}>{busy ? t("Deleting…", "Excluindo…") : t("Delete account", "Excluir conta")}</button>
          </div>
        </form>
      </div>
    </dialog>
  </main>;
}
