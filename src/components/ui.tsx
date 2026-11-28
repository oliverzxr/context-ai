import { CircleCheck, CircleDot, Clock3, TriangleAlert, X } from "lucide-react";
import type { Status } from "@/lib/contracts";

export const statuses = {
  open: { label: "Open", icon: CircleDot },
  waiting: { label: "Needs human", icon: Clock3 },
  resolved: { label: "Resolved", icon: CircleCheck },
};

export function Brand({ className = "" }: { className?: string }) {
  return <span className={`brand-icon ${className}`} aria-hidden="true"><span className="brand-glyph"><i /></span></span>;
}

export function StatusTag({ value }: { value: Status }) {
  const { label, icon: Icon } = statuses[value];
  return <span className={`status-tag ${value}`}><Icon size={13} aria-hidden="true" />{label}</span>;
}

export function initials(name: string) {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");
}

export function time(value: string) {
  return new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

export function shortDate(value: string) {
  const date = new Date(value);
  return date.toDateString() === new Date().toDateString() ? time(value) :
    new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(date);
}

export function Notice({ type, text, dismiss }: {
  type: "error" | "success"; text: string; dismiss: () => void;
}) {
  const error = type === "error";
  const Icon = error ? TriangleAlert : CircleCheck;
  return <div className={`notice ${type}`} role={error ? "alert" : "status"}>
    <Icon size={17} aria-hidden="true" /><span>{text}</span>
    <button type="button" className="icon-button" aria-label={error ? "Dismiss error" : "Dismiss notice"} onClick={dismiss}>
      <X size={16} aria-hidden="true" />
    </button>
  </div>;
}
