import { Aperture, CircleCheck, Clock3, Dot } from "lucide-react";
import type { Status } from "@/lib/contracts";

export const statuses = {
  open: { label: "Open", icon: Dot },
  waiting: { label: "Needs human", icon: Clock3 },
  resolved: { label: "Resolved", icon: CircleCheck },
};

export function Brand({ className = "" }: { className?: string }) {
  return <span className={`brand-icon ${className}`} aria-hidden="true"><Aperture size={21} strokeWidth={2} /></span>;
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
