import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import {
  Archive, ArchiveRestore, ArrowDownLeft, ArrowLeft, ArrowUpRight, CalendarClock, ChevronDown, ChevronLeft, ChevronRight, CircleCheck,
  FileText, Headphones, Inbox as InboxIcon, MessageSquare, PanelRight, Plus, Send, ShieldAlert, UserRound, X,
} from "lucide-react";
import { statusTransitions, type Citation, type Conversation, type EventType, type Message, type Settings, type Status, type Thread } from "@/lib/contracts";
import { useLanguage } from "./language";
import { AgentAvatar, initials, shortDate, statuses, StatusTag, SupportContacts, time } from "./ui";
import { usePreferences } from "./preferences";

type Filter = "all" | Exclude<Status, "handling">;
const filters = [
  ["all", "All", "Todas"], ["open", "Open", "Abertas"], ["waiting", "Human", "Humanas"], ["resolved", "Resolved", "Resolvidas"],
] as const satisfies readonly [Filter, string, string][];
const pageSize = 6;
const eventLabels: Record<EventType, [string, string]> = {
  created: ["Conversation created", "Conversa criada"],
  handoff_automatic: ["Automatically sent to the human queue", "Encaminhada automaticamente à fila humana"],
  handoff_manual: ["Sent to the human queue", "Encaminhada à fila humana"],
  claimed: ["Operator took the conversation", "Atendente assumiu a conversa"],
  returned: ["Returned to the AI agent", "Devolvida ao agente de IA"],
  resolved: ["Conversation resolved", "Conversa resolvida"],
  reopened: ["Conversation reopened", "Conversa reaberta"],
  archived: ["Conversation archived", "Conversa arquivada"],
  restored: ["Conversation restored to the inbox", "Conversa restaurada para a fila"],
  security_blocked: ["A protection rule blocked a message", "Uma regra de proteção bloqueou uma mensagem"],
  security_suspected: ["Message marked for review", "Mensagem sinalizada para revisão"],
};
const drawerQuery = "(max-width: 1240px)";
function watchDrawer(update: () => void) {
  const media = window.matchMedia(drawerQuery);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}
const needsDrawer = () => window.matchMedia(drawerQuery).matches;

function searchable(value: string, locale: string) {
  return value.trim().toLocaleLowerCase(locale).normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

function VisitorAvatar({ name, className = "" }: { name: string; className?: string }) {
  const palette = (name.codePointAt(0) ?? 0) % 3;
  return <span className={`visitor-avatar ${className}`} data-palette={palette} aria-hidden="true">{initials(name)}</span>;
}

function localVisitor(value: string, locale: string) {
  return value === "Web visitor" && locale === "pt-BR" ? "Visitante do site" : value;
}
function localTitle(value: string, locale: string) {
  return value === "Web conversation" && locale === "pt-BR" ? "Atendimento pelo site" : value;
}

interface InboxProps {
  conversations: Conversation[];
  thread: Thread | null;
  settings: Settings;
  demo: boolean;
  search: string;
  busy: boolean;
  selecting?: boolean;
  pending: { content: string; draft: string } | null;
  select: (id: string) => Promise<boolean>;
  create: () => Promise<boolean>;
  send: (content: string, operator: boolean) => Promise<boolean>;
  status: (value: Status) => void;
  archive: (archived: boolean) => void;
  openLibrary: () => void;
}

function ConversationList({ conversations, thread, busy, search, select, create }: InboxProps) {
  const { t, locale } = useLanguage();
  const { sort } = usePreferences();
  const [filter, setFilter] = useState<Filter>("all");
  const [archiveOnly, setArchiveOnly] = useState(false);
  const [pagination, setPagination] = useState({ query: "", index: 0 });
  const list = useRef<HTMLDivElement>(null);
  const query = searchable(search, locale);
  const matchingSearch = conversations.filter((item) =>
    (archiveOnly ? !!item.archivedAt : !item.archivedAt || !!query) &&
    searchable(`${localTitle(item.title, locale)} ${localVisitor(item.visitor, locale)} ${item.preview}`, locale).includes(query));
  const counts: Record<Filter, number> = { all: matchingSearch.length, open: 0, waiting: 0, resolved: 0 };
  matchingSearch.forEach(({ status }) => counts[status === "handling" ? "waiting" : status]++);
  const sorted = sort === "oldest" ? matchingSearch.toReversed() : matchingSearch;
  const matches = sorted.filter((item) => archiveOnly || filter === "all" || item.status === filter ||
    (filter === "waiting" && item.status === "handling"));
  const lastPage = Math.max(0, Math.ceil(matches.length / pageSize) - 1);
  const page = pagination.query === query ? Math.min(pagination.index, lastPage) : 0;
  const start = page * pageSize;
  const end = Math.min(start + pageSize, matches.length);
  function goTo(index: number) {
    setPagination({ query, index });
    if (list.current) list.current.scrollTop = 0;
  }
  return <aside className="inbox-list" aria-label={t("Conversation list", "Lista de conversas")}>
    <div className="list-header">
      {archiveOnly ? <strong className="archive-heading">{t("Archived", "Arquivadas")}</strong> :
      <div className="filters" role="group" aria-label={t("Filter conversations", "Filtrar conversas")}>
        {filters.map(([value, label, pt]) => <button key={value} type="button" className={filter === value ? "selected" : ""}
          aria-pressed={filter === value} onClick={() => { setFilter(value); goTo(0); }}>
          {t(label, pt)} {value !== "resolved" && <span className={`filter-count ${value}`}>{counts[value]}</span>}
        </button>)}
      </div>}
      {!archiveOnly && <button type="button" className="icon-button list-create" onClick={create} disabled={busy}
        aria-label={t("New conversation", "Nova conversa")} title={t("New conversation", "Nova conversa")}><Plus size={19} aria-hidden="true" /></button>}
    </div>
    <div className="conversation-items" ref={list}>
      {matches.slice(start, end).map((item) => <button key={item.id} type="button" onClick={() => select(item.id)}
        className={`conversation-item ${thread?.id === item.id ? "selected" : ""}`}
        aria-current={thread?.id === item.id ? "true" : undefined} disabled={busy}>
        <VisitorAvatar name={localVisitor(item.visitor, locale)} />
        <span className="item-text">
          <span className="item-meta"><strong>{localVisitor(item.visitor, locale)}</strong><time dateTime={item.updatedAt}>{shortDate(item.updatedAt, locale)}</time></span>
          <span className="item-title">{localTitle(item.title, locale)}</span>
          {item.preview && item.preview !== item.title && <span className="item-preview">{item.preview}</span>}
          {item.archivedAt ? <span className="status-tag"><Archive size={13} aria-hidden="true" />{t("Archived", "Arquivada")}</span> : <StatusTag value={item.status} />}
        </span>
      </button>)}
      {!matches.length && <div className="mini-empty">
        <InboxIcon size={23} aria-hidden="true" />
        <strong>{query || filter !== "all" ? t("No matching conversations", "Nenhuma conversa encontrada") :
          archiveOnly ? t("No archived conversations", "Nenhuma conversa arquivada") : t("Your inbox is empty", "Sua caixa de entrada está vazia")}</strong>
        <p>{archiveOnly && !query ? t("Archived conversations appear here after you resolve and archive them.", "Conversas resolvidas aparecem aqui após o arquivamento.") :
          query || filter !== "all" ? t("Try another search or filter.", "Tente outra busca ou filtro.") : t("Start a conversation to test your agent.", "Inicie uma conversa para testar o agente.")}</p>
      </div>}
    </div>
    <div className="list-footer"><span aria-live="polite">{matches.length === 1 ? t("1 conversation", "1 conversa") : matches.length
      ? t(`${start + 1}–${end} of ${matches.length} conversations`, `${start + 1}–${end} de ${matches.length} conversas`)
      : t("0 conversations", "0 conversas")}</span>
      <div className="list-pagination">
        <button type="button" className={`icon-button archive-toggle ${archiveOnly ? "selected" : ""}`} aria-pressed={archiveOnly}
          aria-label={t("Archived conversations", "Conversas arquivadas")} title={t("Archived conversations", "Conversas arquivadas")}
          onClick={() => { setArchiveOnly(!archiveOnly); setFilter("all"); goTo(0); }}><Archive size={17} aria-hidden="true" /></button>
        <button type="button" className="icon-button" onClick={() => goTo(page - 1)} disabled={page === 0} aria-label={t("Previous page", "Página anterior")}><ChevronLeft size={17} aria-hidden="true" /></button>
        <button type="button" className="icon-button" onClick={() => goTo(page + 1)} disabled={page === lastPage} aria-label={t("Next page", "Próxima página")}><ChevronRight size={17} aria-hidden="true" /></button>
      </div>
    </div>
  </aside>;
}

type SourceSelection = { messageId: string; index: number };

function SourceCard({ source, active, onClick, label, compact }: {
  source: Citation; active: boolean; onClick: (button: HTMLButtonElement) => void; label?: string; compact?: boolean;
}) {
  const { t } = useLanguage();
  return <button type="button" className={`citation-button ${compact ? "citation-action" : "citation-card"}`}
    aria-pressed={active}
    title={source.name} onClick={(event) => onClick(event.currentTarget)}>
    {label && <span className="sr-only">{label}</span>}
    <span className="citation-icon"><FileText size={17} aria-hidden="true" /></span>
    {compact ? <strong>{t("View evidence", "Ver evidência")}</strong> :
      <span className="citation-info"><strong>{source.name}</strong>
        <small>{source.page ? t(`Page ${source.page}`, `Página ${source.page}`) : t("Knowledge base excerpt", "Trecho da base de conhecimento")}</small>
      </span>}
    {!compact && <ChevronRight size={16} aria-hidden="true" />}
  </button>;
}

function TranscriptMessage({ message, visitor, agent, profile, active, pick, compact, handoff, busy }: {
  message: Message; visitor: string; agent: string; active?: SourceSelection;
  profile?: Settings["profile"];
  pick: (selection: SourceSelection, trigger: HTMLButtonElement) => void;
  compact?: boolean; handoff?: () => void; busy?: boolean;
}) {
  const { t, locale } = useLanguage();
  const isVisitor = message.role === "visitor";
  const isAgent = message.role === "agent";
  const parts = isAgent && message.citations.length ? message.content.split(/(\[\d+\])/) : [message.content];
  const content = parts.map((part, position) => {
    const index = Number(/^\[(\d+)\]$/.exec(part)?.[1]) - 1;
    if (!message.citations[index]) return part;
    if (message.citations.length === 1 && position === parts.length - 2 && !parts.at(-1)?.trim()) return "";
    return <button key={position} className="inline-reference" type="button"
      aria-label={t(`Go to citation ${index + 1}`, `Ir para a citação ${index + 1}`)}
      onClick={(event) => pick({ messageId: message.id, index }, event.currentTarget)}>{part}</button>;
  });
  return <article className={`message ${isVisitor ? "visitor" : isAgent ? "reply" : "operator"}`} id={`message-${message.id}`}>
    {isVisitor ? <VisitorAvatar name={visitor} className="speaker-avatar" /> : isAgent ? <AgentAvatar name={agent} avatar={profile?.avatar} /> :
      <span className="speaker-avatar operator-avatar"><Headphones size={17} aria-hidden="true" /></span>}
    <div className="message-inner">
      <div className="message-meta">
        <strong>{isVisitor ? visitor : isAgent ? agent : message.operatorName || t("Human operator", "Atendente humano")}</strong>
        {isAgent && <span className="agent-label">{t("AI agent", "Agente IA")}</span>}
        {!isVisitor && !isAgent && <span className="agent-label human-label">{t("Human", "Humano")}</span>}
        {message.createdAt && <time dateTime={message.createdAt}>{time(message.createdAt, locale)}</time>}
      </div>
      <div className="bubble">{content}</div>
      {(message.outcome === "insufficient" || message.outcome === "offered") && <span className="reply-meta knowledge-gap">
        <Headphones size={14} aria-hidden="true" /> {t("Knowledge gap", "Evidência insuficiente")}
      </span>}
      {message.outcome === "offered" && handoff && <button className="button secondary" type="button" disabled={busy}
        onClick={handoff}>{t("Accept human support", "Aceitar atendimento humano")}</button>}
      {(message.outcome === "offered" || message.outcome === "insufficient") && <SupportContacts email={profile?.supportEmail} url={profile?.contactUrl} />}
      {!!message.citations.length && <div className={compact ? "message-actions" : "message-sources"}>
        {message.citations.map((source, index) => <SourceCard key={`${source.id}-${index}`} source={source} compact={compact}
          label={compact ? undefined : t(`Source ${index + 1},`, `Fonte ${index + 1},`)}
          active={message.id === active?.messageId && index === active.index}
          onClick={(button) => pick({ messageId: message.id, index }, button)} />)}
        {compact && handoff && <button type="button" className="button secondary" onClick={handoff} disabled={busy}>
          <UserRound size={16} aria-hidden="true" />{t("Talk to an operator", "Falar com um atendente")}
        </button>}
      </div>}
    </div>
  </article>;
}

function EvidencePanel({ thread, message, index, pick, update, archive, openLibrary, busy, agentName, demo, back, jumpToReply, drawer }: {
  thread: Thread; message?: Message; index: number; pick: (value: SourceSelection) => void;
  update: (value: Status) => void; archive: (archived: boolean) => void; openLibrary: () => void;
  busy: boolean; agentName: string; demo: boolean; back: () => void; jumpToReply: () => void; drawer: boolean;
}) {
  const { t, locale } = useLanguage();
  const citations = message?.citations ?? [];
  const source = citations[index];
  const groups = new Map<string, { source: Citation; messageId: string; index: number }[]>();
  for (const reply of thread.messages.toReversed()) reply.citations.forEach((item, index) => {
    const key = item.documentId ?? item.name;
    const group = groups.get(key) ?? [];
    const previous = group.findIndex(({ source }) => source.id === item.id);
    if (previous < 0) group.push({ source: item, messageId: reply.id, index });
    else if (reply.id === message?.id) group[previous] = { source: item, messageId: reply.id, index };
    groups.set(key, group);
  });
  const lastReply = thread.messages.findLast(({ role }) => role !== "visitor");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (drawer && !dialog.current?.open) dialog.current?.showModal(); }, [drawer]);
  const content = <>
    <div className="evidence-head">
      <h2 id="evidence-title" tabIndex={-1}>{drawer ? t("Evidence", "Evidências") : t("Customer", "Cliente")}</h2>
      <button className="icon-button" type="button" aria-label={t("Back to conversation", "Voltar à conversa")} onClick={back}><X size={19} aria-hidden="true" /></button>
    </div>
    <div className="client-profile">
      {drawer && <h3>{t("Customer", "Cliente")}</h3>}
      <div className="client-identity"><VisitorAvatar name={localVisitor(thread.visitor, locale)} /><div><strong>{localVisitor(thread.visitor, locale)}</strong><p>{localTitle(thread.title, locale)}</p></div></div>
      <p><CalendarClock size={17} aria-hidden="true" /> {t("Last activity", "Última atividade")} <time dateTime={thread.updatedAt}>{shortDate(thread.updatedAt, locale)}</time></p>
      {demo && <p><UserRound size={17} aria-hidden="true" /> {t("Fictional customer", "Contato demonstrativo")}</p>}
    </div>
    <div className="client-support">
      <div className="section-line"><h3>{t("Conversation", "Atendimento")}</h3><span className="count">
        {thread.messages.length} {thread.messages.length === 1 ? t("message", "mensagem") : t("messages", "mensagens")}
      </span></div>
      <div className="client-fact"><span>{t("Current status", "Estado atual")}</span><StatusTag value={thread.status} /></div>
      {lastReply && <div className="client-fact"><span>{t("Latest reply", "Última resposta")}</span>
        <strong>{lastReply.role === "agent" ? agentName : lastReply.operatorName || t("Human operator", "Atendente humano")}</strong>
      </div>}
    </div>
    <div className="evidence-content">
      <div className="section-line"><h3>{t("Relevant context", "Contexto relevante")}</h3>
        <span className="count">{groups.size} {groups.size === 1 ? t("source", "fonte") : t("sources", "fontes")}</span></div>
      {!!groups.size && <><p className="evidence-note">{t("Sources cited in this conversation", "Fontes citadas ao longo do atendimento")}</p>
        <div className="source-list">
          {Array.from(groups, ([key, entries]) => entries.length === 1 ?
            <SourceCard key={key} source={entries[0].source} active={source?.id === entries[0].source.id}
              onClick={() => pick(entries[0])} /> :
            <details key={key} open={entries.some((entry) => entry.source.id === source?.id) || undefined}>
              <summary>{entries[0].source.name} <span className="count">{entries.length}</span></summary>
              {entries.map((entry) => <SourceCard key={entry.source.id} source={entry.source}
                active={source?.id === entry.source.id} onClick={() => pick(entry)} />)}
            </details>)}
        </div></>}
      {message && source ? <>
        <figure className="quote" id="selected-evidence" aria-live="polite" tabIndex={-1}>
          <figcaption><FileText size={15} aria-hidden="true" /> {t("Evidence excerpt", "Trecho de referência")}</figcaption>
          <blockquote>{source.excerpt}</blockquote>
        </figure>
        <button type="button" onClick={jumpToReply} className="library-link">
          {t("Jump to cited reply", "Ir para a resposta citada")} <ArrowUpRight size={14} aria-hidden="true" />
        </button>
      </> : <div className="source-empty"><FileText size={19} aria-hidden="true" />
        <p>{message?.outcome === "insufficient"
          ? t("This reply couldn’t be supported by the knowledge base.", "A base de conhecimento não contém evidências para esta resposta.")
          : t("Sources appear here when the agent cites a document.", "As fontes aparecem aqui quando o agente cita um documento.")}</p></div>}
    </div>
    <div className="conversation-controls">
      <h3>{t("Conversation actions", "Ações do atendimento")}</h3>
      <div className="status-actions">
        {thread.status === "open" && <button className="button secondary" type="button" onClick={() => update("waiting")} disabled={busy}><Headphones size={16} aria-hidden="true" /> {t("Send to human", "Encaminhar para humano")}</button>}
        {thread.status === "waiting" && <button className="button primary" type="button" onClick={() => update("handling")} disabled={busy}><Headphones size={16} aria-hidden="true" /> {t("Take conversation", "Assumir conversa")}</button>}
        {thread.status !== "resolved" && <button className="button secondary" type="button" onClick={() => update("resolved")} disabled={busy}><CircleCheck size={16} aria-hidden="true" /> {t("Mark resolved", "Marcar como resolvida")}</button>}
        {thread.status !== "open" && !thread.archivedAt && <button className="button secondary" type="button" onClick={() => update("open")} disabled={busy}><ArrowDownLeft size={16} aria-hidden="true" /> {thread.status === "resolved" ? t("Reopen conversation", "Reabrir conversa") : t("Return to agent", "Devolver ao agente")}</button>}
        {thread.status === "resolved" && <button className="button secondary" type="button" onClick={() => archive(!thread.archivedAt)} disabled={busy}>
          {thread.archivedAt ? <><ArchiveRestore size={16} aria-hidden="true" />{t("Restore conversation", "Restaurar conversa")}</> :
            <><Archive size={16} aria-hidden="true" />{t("Archive conversation", "Arquivar conversa")}</>}</button>}
      </div>
      <button type="button" className="library-link" onClick={openLibrary}>{t("Open Data", "Abrir Dados")} <ArrowUpRight size={14} aria-hidden="true" /></button>
    </div>
    {!!thread.events.length && <details className="conversation-events">
      <summary>{t("Activity history", "Histórico de atividade")} <span className="count">{thread.events.length}</span></summary>
      <ol>{thread.events.map((event) => <li key={event.id}><span>{t(...eventLabels[event.type])}</span>
        <time dateTime={event.createdAt}>{shortDate(event.createdAt, locale)}</time></li>)}</ol>
    </details>}
  </>;
  return drawer ? <dialog ref={dialog} className="evidence-panel context-drawer" aria-labelledby="evidence-title" id="conversation-evidence"
    onCancel={(event) => { event.preventDefault(); back(); }}>{content}</dialog> :
    <aside className="evidence-panel" aria-label={t("Conversation evidence", "Evidências da conversa")} id="conversation-evidence">{content}</aside>;
}

function Composer({ thread, busy, send, status, demo }: Pick<InboxProps, "busy" | "send" | "status" | "demo"> & { thread: Thread }) {
  const { t } = useLanguage();
  const { enterSends } = usePreferences();
  const [draft, setDraft] = useState("");
  const [role, setRole] = useState<"auto" | "operator" | "visitor">("auto");
  const realVisitor = !demo && thread.visitor === "Web visitor";
  const operator = thread.status === "handling" && (realVisitor || role !== "visitor");
  const label = operator ? t("Reply as operator", "Responder como atendente") :
    demo ? t("Message as visitor", "Mensagem como visitante") : t("Test message as visitor", "Mensagem de teste como visitante");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = draft.trim();
    if (!value || busy) return;
    setDraft("");
    if (!await send(value, operator)) setDraft(value);
  }
  if (thread.archivedAt) return <div className="resolved-note"><Archive size={18} aria-hidden="true" /> {t("Archived conversation. Restore to return it to the inbox.", "Conversa arquivada. Restaure para devolvê-la à fila.")}</div>;
  if (thread.status === "resolved") return <div className="resolved-note"><CircleCheck size={18} aria-hidden="true" /> {t("Conversation resolved. Reopen it to send a reply.", "Conversa resolvida. Reabra para enviar uma resposta.")}</div>;
  if (realVisitor && thread.status === "open") return <div className="resolved-note">{t("The agent is handling messages from this visitor.", "O agente está respondendo às mensagens deste visitante.")}</div>;
  return <form className="composer" onSubmit={submit} aria-busy={busy}>
    {thread.status === "waiting" && <div className="human-queue-banner"><span>{t("Waiting for an operator", "Aguardando um atendente")}</span>
      <button type="button" className="button secondary" onClick={() => status("handling")} disabled={busy}>{t("Take conversation", "Assumir conversa")}</button>
    </div>}
    {thread.status === "handling" && !realVisitor && <div className="role-controls" role="group" aria-label={t("Reply role", "Perfil de resposta")}>
      <button type="button" aria-pressed={operator} className={operator ? "selected" : ""} onClick={() => setRole("operator")}>{t("Operator", "Atendente")}</button>
      <button type="button" aria-pressed={!operator} className={!operator ? "selected" : ""} onClick={() => setRole("visitor")}>{t("Visitor", "Visitante")}</button>
    </div>}
    {(!realVisitor || operator) && <div className="compose-box">
      <label className="sr-only" htmlFor="message">{label}</label>
      <textarea id="message" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={1500} rows={2}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing &&
            (enterSends || event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }} placeholder={t("Type a message…", "Digite uma mensagem…")} readOnly={busy} />
      <div className="compose-tools">
        <span className="compose-role">{operator ? <Headphones size={16} aria-hidden="true" /> : <UserRound size={16} aria-hidden="true" />}{label}</span>
        <span className="send-controls"><span>{enterSends ? t("Enter ↵ to send", "Enter ↵ para enviar") :
          t("Ctrl / ⌘ + Enter to send", "Ctrl / ⌘ + Enter para enviar")}</span>
          <button className="button primary send-button" type="submit" disabled={!draft.trim() || busy} aria-label={t("Send", "Enviar")} title={t("Send", "Enviar")}>
            <Send size={17} aria-hidden="true" />
          </button>
        </span>
      </div>
    </div>}
  </form>;
}

function ThreadView({ thread, settings, busy, pending, status, archive, send, demo, openLibrary, back, contextOpen, setContextOpen, drawer }:
InboxProps & { thread: Thread; back: () => void; contextOpen: boolean; setContextOpen: (value: boolean) => void; drawer: boolean }) {
  const { t, locale } = useLanguage();
  const [selection, setSelection] = useState<SourceSelection>();
  const messageList = useRef<HTMLDivElement>(null);
  const statusMenu = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const stickToBottom = useRef(true);
  useEffect(() => {
    const scroll = messageList.current;
    if (scroll && stickToBottom.current) scroll.scrollTop = scroll.scrollHeight;
  }, [thread.messages.length, pending]);

  const lastAnswer = thread.messages.findLast((item) => item.role === "agent");
  const selectedMessage = thread.messages.find((item) => item.id === selection?.messageId) ??
    thread.messages.findLast((item) => item.citations.length > 0);
  const active = selectedMessage ? { messageId: selectedMessage.id, index: selection?.messageId === selectedMessage.id ? selection.index : 0 } : undefined;
  const repeatedSource = lastAnswer?.citations.length === 1 && thread.messages.some((message) =>
    message.id !== lastAnswer.id && message.citations.some(({ id }) => id === lastAnswer.citations[0].id));
  const first = thread.messages[0];
  const firstDay = first ? new Date(first.createdAt) : null;
  const timelineDate = firstDay ? new Intl.DateTimeFormat(locale, { month: "long", day: "numeric" }).format(firstDay) : "";
  const today = firstDay?.toDateString() === new Date().toDateString();

  function openEvidence(button: HTMLButtonElement, next?: SourceSelection) {
    trigger.current = button;
    if (next) setSelection(next);
    setContextOpen(true);
    requestAnimationFrame(() => {
      const target = document.getElementById(next ? "selected-evidence" : "evidence-title");
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest" });
    });
  }
  function returnToThread() {
    setContextOpen(false);
    requestAnimationFrame(() => {
      if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true });
      else document.getElementById("conversation-title")?.focus();
    });
  }
  function jumpToReply() {
    if (drawer) setContextOpen(false);
    requestAnimationFrame(() => {
      if (!selectedMessage) return;
      const reply = document.getElementById(`message-${selectedMessage.id}`);
      reply?.querySelector<HTMLButtonElement>(".citation-button[aria-pressed='true']")?.focus({ preventScroll: true });
      if (!reply?.contains(document.activeElement)) document.getElementById("conversation-title")?.focus({ preventScroll: true });
      reply?.scrollIntoView({ block: "nearest" });
    });
  }

  const prompts = settings.profile?.suggestions?.length ? settings.profile.suggestions : demo ? [
    t("How many days do I have to return an order?", "Quantos dias tenho para devolver um pedido?"),
    t("What is the standard shipping time?", "Qual é o prazo da entrega padrão?"),
    t("How do I report a damaged item?", "Como comunico um item danificado?"),
  ] : [];
  return <>
    <section className="thread-panel" aria-label={t("Conversation transcript", "Histórico da conversa")} id="conversation-transcript">
      <div className="thread-header">
        <button type="button" className="icon-button mobile-back" aria-label={t("Back to conversations", "Voltar às conversas")} onClick={back}><ArrowLeft size={19} aria-hidden="true" /></button>
        <div className="thread-heading">
          <h2 id="conversation-title" tabIndex={-1}><button type="button" className="profile-button" onClick={(event) => openEvidence(event.currentTarget)}
            aria-expanded={contextOpen} aria-controls={contextOpen ? "conversation-evidence" : undefined}>
            <VisitorAvatar name={localVisitor(thread.visitor, locale)} className="thread-avatar" /><span>{localVisitor(thread.visitor, locale)}</span>
          </button></h2><p>{localTitle(thread.title, locale)}</p>
        </div>
        <details className="thread-status-menu" ref={statusMenu}>
          <summary>{thread.archivedAt ? <span className="status-tag"><Archive size={13} aria-hidden="true" />{t("Archived", "Arquivada")}</span> :
            <StatusTag value={thread.status} />}<ChevronDown size={14} aria-hidden="true" /></summary>
          <div>{!thread.archivedAt && statusTransitions[thread.status].map((value) => <button type="button" key={value} disabled={busy}
            onClick={() => { statusMenu.current?.removeAttribute("open"); status(value); }}>{t(statuses[value].label, statuses[value].pt)}</button>)}
            {thread.status === "resolved" && <button type="button" disabled={busy} onClick={() => {
              statusMenu.current?.removeAttribute("open");
              archive(!thread.archivedAt);
            }}>{thread.archivedAt ? t("Restore conversation", "Restaurar conversa") : t("Archive conversation", "Arquivar conversa")}</button>}</div>
        </details>
        <button type="button" className="icon-button context-toggle" aria-expanded={contextOpen}
          aria-label={contextOpen ? t("Close customer panel", "Fechar painel do cliente") : t("Open customer panel", "Abrir painel do cliente")}
          aria-controls={contextOpen ? "conversation-evidence" : undefined}
          onClick={(event) => contextOpen ? returnToThread() : openEvidence(event.currentTarget)}>
          <PanelRight size={18} aria-hidden="true" />
        </button>
      </div>
      {thread.events.some(({ type }) => type === "security_blocked" || type === "security_suspected") &&
        <div className="thread-security"><ShieldAlert size={16} aria-hidden="true" />
          {thread.events.some(({ type }) => type === "security_blocked") ? t("A protection rule blocked a message. See the activity history.", "Uma regra de proteção bloqueou uma mensagem. Consulte o histórico.") :
            t("A message was marked for review. See the activity history.", "Uma mensagem foi sinalizada para revisão. Consulte o histórico.")}</div>}
      <div className="messages" ref={messageList} aria-label={t("Messages", "Mensagens")} onScroll={(event) => {
        const element = event.currentTarget;
        stickToBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 90;
      }}><div className="messages-content">
        <div className="timeline">{first ? <time dateTime={first.createdAt}>{today ? t("Today, ", "Hoje, ") : ""}{timelineDate}</time> :
          t("New conversation", "Nova conversa")}</div>
        {!thread.messages.length && !pending && <div className="thread-empty">
          <span className="empty-icon"><MessageSquare size={23} aria-hidden="true" /></span><h3>{t("Start a conversation", "Inicie uma conversa")}</h3>
          <p>{settings.profile?.welcome || t("Ask about a policy or product covered by your knowledge base.", "Pergunte sobre uma política ou produto da base de conhecimento.")}</p>
          {!demo && <button type="button" className="library-link" onClick={openLibrary}>{t("Open Data", "Abrir Dados")} <ArrowUpRight size={14} aria-hidden="true" /></button>}
          {!!prompts.length && <div className="prompt-list">{prompts.map((prompt) => <button type="button" key={prompt}
            onClick={() => void send(prompt, false)} disabled={busy}>{prompt}<ArrowUpRight size={14} aria-hidden="true" /></button>)}</div>}
        </div>}
        {thread.messages.map((message) => <TranscriptMessage key={message.id} message={message} visitor={localVisitor(thread.visitor, locale)} agent={settings.name} profile={settings.profile}
          active={active} pick={(next, button) => openEvidence(button, next)} compact={repeatedSource && message.id === lastAnswer?.id}
          handoff={thread.status === "open" && (message.outcome !== "offered" || message.id === lastAnswer?.id) ? () => status("waiting") : undefined} busy={busy} />)}
        {pending && <>
          <TranscriptMessage message={{ id: "pending", role: "visitor", content: pending.content, createdAt: "", outcome: null, citations: [] }}
            visitor={thread.visitor} agent={settings.name} pick={(next, button) => openEvidence(button, next)} />
          {pending.draft && <TranscriptMessage message={{ id: "stream", role: "agent", content: pending.draft, createdAt: "", outcome: null, citations: [] }}
            visitor={thread.visitor} agent={settings.name} profile={settings.profile} pick={(next, button) => openEvidence(button, next)} />}
          <div role="status" className="thread-working"><AgentAvatar />{pending.draft ? t("Streaming reply…", "Enviando resposta…") : t("Sending message…", "Enviando mensagem…")}</div>
        </>}
      </div></div>
      <Composer thread={thread} busy={busy} send={send} status={status} demo={demo} />
    </section>
    {contextOpen && <EvidencePanel thread={thread} message={selectedMessage} index={active?.index ?? 0} pick={setSelection}
      update={status} archive={archive} openLibrary={openLibrary} busy={busy} agentName={settings.name} demo={demo} drawer={drawer} back={returnToThread} jumpToReply={jumpToReply} />}
  </>;
}

export function Inbox(props: InboxProps) {
  const { t } = useLanguage();
  const [panel, setPanel] = useState<"list" | "thread">("list");
  const [contextOverride, setContextOpen] = useState<boolean>();
  const preferences = usePreferences();
  const drawer = useSyncExternalStore(watchDrawer, needsDrawer, () => false);
  const contextOpen = !!props.thread && (contextOverride ?? (!drawer && preferences.contextOpen));
  const inbox = useRef<HTMLDivElement>(null);
  const focusOnOpen = useRef(false);
  const { thread, create, busy, select } = props;

  useEffect(() => {
    if (panel !== "thread" || !thread?.id || !focusOnOpen.current) return;
    focusOnOpen.current = false;
    if (window.matchMedia("(max-width: 940px)").matches) {
      document.getElementById("conversation-title")?.focus({ preventScroll: true });
    }
  }, [panel, thread?.id]);

  async function openThread(action: () => Promise<boolean>) {
    if (!await action()) return false;
    focusOnOpen.current = panel !== "thread";
    setPanel("thread");
    return true;
  }
  function openList() {
    setPanel("list");
    requestAnimationFrame(() => (inbox.current?.querySelector<HTMLElement>(".conversation-item[aria-current='true']") ??
      inbox.current?.querySelector<HTMLElement>(".list-create, .archive-toggle"))?.focus());
  }
  return <div className="inbox-grid" data-panel={thread ? panel : "list"} data-context={contextOpen && !drawer ? "open" : "closed"} ref={inbox}>
    <ConversationList {...props} select={(id) => openThread(() => select(id))} create={() => openThread(create)} />
    {thread ? <ThreadView {...props} busy={busy || !!props.selecting} key={thread.id} thread={thread} back={openList}
      contextOpen={contextOpen} setContextOpen={setContextOpen} drawer={drawer} /> :
      <section className="inbox-empty">
        <span className="empty-icon"><MessageSquare size={24} aria-hidden="true" /></span><h2>{t("No conversation selected", "Nenhuma conversa selecionada")}</h2>
        <p>{t("Start a conversation to see how your agent uses the knowledge base.", "Inicie uma conversa para ver como o agente usa a base de conhecimento.")}</p>
        <button className="button primary" type="button" onClick={() => { void openThread(create); }} disabled={busy}><Plus size={17} aria-hidden="true" /> {t("Start a conversation", "Iniciar conversa")}</button>
      </section>}
    {props.selecting && <p className="thread-load-status" role="status">{t("Loading conversation…", "Carregando conversa…")}</p>}
  </div>;
}
