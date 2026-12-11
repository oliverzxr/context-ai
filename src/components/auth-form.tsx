"use client";

import { Eye, EyeOff } from "lucide-react";
import { useId, useState } from "react";
import { passwordIssue } from "@/lib/auth-policy";
import { useLanguage } from "./language";

export const accountChanges = "contextai:account-changed";
export class AuthRequestError extends Error {
  constructor(code: string, public retryAfter = 0) { super(code); }
}

export async function authRequest<T>(body?: object): Promise<T> {
  const response = await fetch(body ? "/api/auth" : "/api/auth/account", {
    cache: "no-store", method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  if (!response.ok) throw new AuthRequestError(result.error?.code ?? "auth_unavailable", Number(response.headers.get("Retry-After")) || 0);
  if (body && "action" in body && ["login", "confirm", "logout", "delete", "reset", "change_password"].includes(String(body.action)) &&
      typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(accountChanges);
      channel.postMessage("changed");
      channel.close();
    } catch { /* The API still rejects stale workspace scopes when the browser disables broadcasts. */ }
  }
  return result;
}

export function useAuthErrors() {
  const { t } = useLanguage();
  return (error: unknown) => {
    const code = error instanceof Error ? error.message : "";
    switch (code) {
      case "auth_rate_limited": case "rate_limited":
        return t("Too many attempts. Wait before trying again.", "Muitas tentativas. Aguarde antes de tentar novamente.");
      case "auth_email_unverified":
        return t("Verify your email before signing in.", "Verifique seu e-mail antes de entrar.");
      case "account_required":
        return t("Sign in again to continue.", "Entre novamente para continuar.");
      case "auth_signup_closed":
        return t("New registration is currently paused. You can still sign in or try the demo.",
          "Novos cadastros estão suspensos. Você ainda pode entrar ou experimentar a demonstração.");
      case "auth_signup_region":
        return t("New accounts for the pilot are available in Brazil.", "O cadastro do piloto está disponível no Brasil.");
      case "auth_adult_required":
        return t("Confirm that you are at least 18 years old.", "Confirme que você tem pelo menos 18 anos.");
      case "auth_code_unverified":
        return t("Check that the code matches your latest email. If it has expired, request a new one.", "Confira se o código é o do e-mail mais recente. Se expirou, solicite outro.");
      case "auth_code_invalid":
        return t("The code is incorrect. Check it and try again.", "O código está incorreto. Confira e tente novamente.");
      case "auth_recovery_expired":
        return t("Your recovery session expired. Verify a new code to continue.", "Sua sessão de recuperação expirou. Verifique um novo código para continuar.");
      case "auth_password_unchanged":
        return t("Choose a password different from your current one.", "Escolha uma senha diferente da atual.");
      case "auth_password_rejected":
        return t("This password was rejected by the security policy. Try a longer, unique passphrase.", "A política de segurança recusou esta senha. Use uma frase mais longa e exclusiva.");
      case "auth_mail_unavailable":
        return t("Email delivery is temporarily unavailable. Try again later.", "O envio de e-mail está temporariamente indisponível. Tente mais tarde.");
      case "auth_delete_pending":
        return t("Workspace data was erased. Retry to finish deleting your account.", "Os dados do workspace foram excluídos. Tente novamente para concluir a exclusão da conta.");
      case "auth_confirmation_mismatch":
        return t("Enter the email address of this account.", "Digite o e-mail desta conta.");
      case "invalid_input":
        return t("Check the fields and try again.", "Confira os campos e tente novamente.");
      case "auth_rejected":
        return t("Check your email or password and try again.", "Confira o e-mail ou a senha e tente novamente.");
      default:
        return t("The account service is temporarily unavailable.", "O serviço de contas está temporariamente indisponível.");
    }
  };
}

export function usePasswordIssue() {
  const { t } = useLanguage();
  return (value: unknown) => {
    const issue = passwordIssue(typeof value === "string" ? value : "");
    if (issue === "tooShort") return t("Use at least 12 characters.", "Use pelo menos 12 caracteres.");
    if (issue === "tooLong") return t("This password is too long. Choose a shorter password.", "A senha é longa demais. Escolha uma senha mais curta.");
  };
}

export function PasswordField({ label, name = "password", fresh = false, showRules = true }: { label: string; name?: string; fresh?: boolean; showRules?: boolean }) {
  const { t } = useLanguage();
  const id = useId();
  const [visible, setVisible] = useState(false);
  return <div className="password-field">
    <label htmlFor={id}>{label}</label>
    <div className="password-input">
      <input id={id} name={name} type={visible ? "text" : "password"} required
        autoComplete={fresh ? "new-password" : "current-password"} aria-describedby={fresh && showRules ? id + "-rules" : undefined} />
      <button className="icon-button" type="button" aria-pressed={visible}
        aria-label={t("Show password", "Mostrar senha")} onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
      </button>
    </div>
    {fresh && showRules && <small id={id + "-rules"}>{t("Use at least 12 characters.", "Use pelo menos 12 caracteres.")}</small>}
  </div>;
}
