"use client";

import { useRouter } from "next/navigation";
import { LogOut, ShieldCheck, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { meetsPasswordPolicy } from "@/lib/auth-policy";
import { authRequest, PasswordField, useAuthErrors } from "./auth-form";
import { useLanguage } from "./language";
import { initials } from "./ui";

type Profile = { email: string; name: string };

export function AccountSettings() {
  const router = useRouter();
  const { t } = useLanguage();
  const explain = useAuthErrors();
  const [profile, setProfile] = useState<Profile>();
  const [draft, setDraft] = useState("");
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(true);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string }>();
  const [dialogError, setDialogError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const feedbackRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let active = true;
    authRequest<Profile>().then((result) => {
      if (active) { setProfile(result); setDraft(result.name); }
    }).catch(() => { if (active) setProfile(undefined); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [reload]);

  useEffect(() => { if (deleting) dialog.current?.showModal(); }, [deleting]);
  useEffect(() => { if (feedback?.type === "error") feedbackRef.current?.focus(); }, [feedback]);

  async function run(action: "logout" | "save_profile" | "change_password" | "delete", event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (busy) return;
    const fields = event && new FormData(event.currentTarget);
    const payload = fields ? Object.fromEntries(fields) : {};
    const failure = (text: string) => action === "delete" ? setDialogError(text) : setFeedback({ type: "error", text });
    setFeedback(undefined);
    setDialogError("");
    if (action === "change_password") {
      if (typeof payload.password !== "string" || !meetsPasswordPolicy(payload.password)) {
        failure(t("Use at least 12 characters and at most 72 bytes.", "Use pelo menos 12 caracteres e no máximo 72 bytes."));
        return;
      }
      if (payload.password === payload.currentPassword) {
        failure(explain(new Error("auth_password_unchanged")));
        return;
      }
    }
    setBusy(true);
    try {
      const result = await authRequest<{ name?: string }>({ action, ...payload });
      if (action === "save_profile" && profile && result.name) {
        setProfile({ ...profile, name: result.name });
        setDraft(result.name);
        setFeedback({ type: "success", text: t("Profile saved.", "Perfil salvo.") });
      } else {
        router.replace(action === "change_password" ? "/?updated=1" : "/");
        router.refresh();
      }
    } catch (error) { failure(explain(error)); }
    finally { setBusy(false); }
  }

  return <section className="view-panel account-panel" aria-labelledby="account-options">
    <div className="view-heading">
      <div><h2 id="account-options">{t("My account", "Minha conta")}</h2>
        <p>{t("Manage your profile and how you sign in.", "Gerencie seu perfil e seu acesso.")}</p></div>
      <button className="button secondary" type="button" disabled={busy} onClick={() => void run("logout")}>
        <LogOut size={16} aria-hidden="true" />{t("Sign out", "Sair")}
      </button>
    </div>
    {!profile ? <div className="provider-note">
      <p>{busy ? t("Loading account…", "Carregando conta…") : t("Could not load your account details.", "Não foi possível carregar os dados da conta.")}</p>
      {!busy && <button className="button secondary" type="button" onClick={() => { setBusy(true); setReload(reload + 1); }}>
        {t("Try again", "Tentar novamente")}
      </button>}
    </div> : <div className="account-settings-body">
      <form className="ai-form account-profile" onSubmit={(event) => void run("save_profile", event)}>
        <div className="account-identity">
          <span className="visitor-avatar" aria-hidden="true">{initials(profile.name || profile.email.split("@")[0])}</span>
          <span>{profile.email}</span>
        </div>
        <label>{t("Display name", "Nome de exibição")}<input name="name" autoComplete="name" required maxLength={60}
          value={draft} onChange={(event) => setDraft(event.target.value)} /></label>
        <div className="ai-actions">
          <button className="button primary" disabled={busy || !draft.trim() || draft.trim() === profile.name}>{t("Save profile", "Salvar perfil")}</button>
          {draft.trim() !== profile.name && <small>{t("Unsaved changes", "Alterações não salvas")}</small>}
        </div>
      </form>
      <details className="account-password">
        <summary><ShieldCheck size={17} aria-hidden="true" />{t("Change password", "Alterar senha")}</summary>
        <form className="ai-form" onSubmit={(event) => void run("change_password", event)}>
          <p>{t("Confirm your current password. After the change, sign in again.", "Confirme a senha atual. Após a alteração, entre novamente.")}</p>
          <PasswordField name="currentPassword" label={t("Current password", "Senha atual")} />
          <PasswordField fresh label={t("New password", "Nova senha")} />
          <button className="button primary" disabled={busy}>{t("Save new password", "Salvar nova senha")}</button>
        </form>
      </details>
      <div className="account-danger">
        <div><strong>{t("Delete account", "Excluir conta")}</strong><p>{t("Permanently remove your account and private workspace.", "Remova permanentemente sua conta e seu workspace privado.")}</p></div>
        <button className="button danger" type="button" disabled={busy} onClick={() => {
          setDialogError("");
          setDeleting(true);
        }}>{t("Delete account", "Excluir conta")}</button>
      </div>
    </div>}
    {feedback && <p ref={feedbackRef} tabIndex={-1} className={feedback.type === "error" ? "import-error" : "connection-success"} role={feedback.type === "error" ? "alert" : "status"}>{feedback.text}</p>}
    <dialog ref={dialog} className="dialog" aria-labelledby="delete-title" onClose={() => { setDeleting(false); setDialogError(""); }}
      onCancel={(event) => { if (busy) event.preventDefault(); }}>
      {deleting && <div className="dialog-body">
        <TriangleAlert className="account-danger-icon" size={22} aria-hidden="true" />
        <h2 id="delete-title">{t("Permanently delete this account?", "Excluir esta conta permanentemente?")}</h2>
        <p>{t("Your documents, conversations, and credentials will be removed with your workspace. This cannot be undone.",
          "Seus documentos, conversas e credenciais serão removidos com o workspace. A exclusão é irreversível.")}</p>
        <form className="ai-form account-delete" aria-busy={busy} onSubmit={(event) => void run("delete", event)}>
          <label>{t("Confirm your email", "Confirme seu e-mail")}<input name="confirmation" type="email" required autoComplete="email" /></label>
          <PasswordField label={t("Current password", "Senha atual")} />
          {dialogError && <p className="import-error" role="alert">{dialogError}</p>}
          <div className="dialog-actions">
            <button className="button secondary" type="button" onClick={() => dialog.current?.close()} disabled={busy}>{t("Cancel", "Cancelar")}</button>
            <button className="button danger" disabled={busy}>{busy ? t("Deleting…", "Excluindo…") : t("Delete account", "Excluir conta")}</button>
          </div>
        </form>
      </div>}
    </dialog>
  </section>;
}
