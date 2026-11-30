"use client";

import { CircleCheck, CircleDot, Clock3, Headphones, MessageSquare, Sparkles, TriangleAlert, X } from "lucide-react";
import type { AgentProfile, Status } from "@/lib/contracts";
import { useLanguage } from "./language";

export const statuses = {
  open: { label: "Open", pt: "Aberta", icon: CircleDot },
  waiting: { label: "Needs human", pt: "Aguardando humano", icon: Clock3 },
  handling: { label: "In human support", pt: "Em atendimento humano", icon: Headphones },
  resolved: { label: "Resolved", pt: "Resolvida", icon: CircleCheck },
};

export function Brand({ className = "" }: { className?: string }) {
  return <span className={`brand-icon ${className}`} aria-hidden="true"><span className="brand-glyph"><i /></span></span>;
}

export function StatusTag({ value }: { value: Status }) {
  const { t } = useLanguage();
  const { label, pt, icon: Icon } = statuses[value];
  return <span className={`status-tag ${value}`}><Icon size={13} aria-hidden="true" />{t(label, pt)}</span>;
}

export function initials(name: string) {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");
}

export function AgentAvatar({ name = "", avatar = "spark" }: { name?: string; avatar?: AgentProfile["avatar"] }) {
  return <span className="speaker-avatar agent-avatar" aria-hidden="true">{avatar === "initials" ? initials(name || "AI") :
    avatar === "message" ? <MessageSquare size={18} /> : <Sparkles size={19} />}</span>;
}

export function SupportContacts({ email, url }: { email?: string; url?: string }) {
  const { t } = useLanguage();
  return <span className="support-contacts">
    {email && <a className="library-link" href={`mailto:${encodeURIComponent(email)}`}>{t("Email support", "Enviar e-mail ao suporte")}</a>}
    {url && <a className="library-link" href={url} target="_blank" rel="noreferrer">{t("Contact options", "Outras opções de contato")}</a>}
  </span>;
}

export function time(value: string, locale = "en") {
  return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

export function shortDate(value: string, locale = "en") {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return time(value, locale);
  if (date.toDateString() === yesterday.toDateString()) return locale === "pt-BR" ? "Ontem" : "Yesterday";
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(date);
}

export function Notice({ type, text, dismiss }: {
  type: "error" | "success"; text: string; dismiss: () => void;
}) {
  const { t } = useLanguage();
  const error = type === "error";
  const Icon = error ? TriangleAlert : CircleCheck;
  return <div className={`notice ${type}`} role={error ? "alert" : "status"}>
    <Icon size={17} aria-hidden="true" /><span>{text}</span>
    <button type="button" className="icon-button" aria-label={error ? t("Dismiss error", "Dispensar erro") : t("Dismiss notice", "Dispensar aviso")} onClick={dismiss}>
      <X size={16} aria-hidden="true" />
    </button>
  </div>;
}
