import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowDownLeft, ArrowLeft, ArrowUp, ArrowUpRight, BookOpen, ChevronRight, CircleCheck, FileText, Headphones,
  Inbox as InboxIcon, MessageSquare, Plus, Search, UserRound,
} from "lucide-react";
import type { Citation, Conversation, Message, Settings, Status, Thread } from "@/lib/contracts";
import { Brand, initials, shortDate, StatusTag, time } from "./ui";

export type Filter = "all" | Status;
const filters: { value: Filter; title: string }[] = [
  { value: "all", title: "All" }, { value: "open", title: "Open" },
  { value: "waiting", title: "Needs human" }, { value: "resolved", title: "Resolved" },
];

const prompts = ["How many days do I have to return an order?", "What is the standard shipping time?", "How do I report a damaged item?"];

function VisitorAvatar({ name, className = "" }: { name: string; className?: string }) {
  const palette = (name.codePointAt(0) ?? 0) % 3;
  return <span className={`visitor-avatar ${className}`} data-palette={palette} aria-hidden="true">{initials(name)}</span>;
}

interface InboxProps {
  conversations: Conversation[];
  thread: Thread | null;
  settings: Settings;
  demo: boolean;
  busy: boolean;
  pending: { content: string; draft: string } | null;
  select: (id: string) => Promise<boolean>;
  create: () => Promise<boolean>;
  send: (content: string, operator: boolean) => Promise<boolean>;
  status: (value: Status) => void;
  openLibrary: () => void;
}

function ConversationList({ conversations, thread, busy, select, create }: InboxProps) {
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const matches = conversations.filter((item) => (filter === "all" || item.status === filter) &&
    `${item.title} ${item.visitor} ${item.preview}`.toLowerCase().includes(search.trim().toLowerCase()));
  return <aside className="inbox-list" aria-label="Conversation list">
    <div className="list-header">
      <h2 className="list-title">Conversations</h2>
      <button type="button" className="icon-button list-create" onClick={create} disabled={busy} aria-label="New conversation"><Plus size={18} /></button>
    </div>
    <label className="search-field">
      <Search size={16} aria-hidden="true" />
      <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search conversations" aria-label="Search conversations" />
    </label>
    <div className="filters" role="group" aria-label="Filter conversations">
      {filters.map(({ value, title }) => <button key={value} type="button" className={filter === value ? "selected" : ""}
        aria-pressed={filter === value} onClick={() => setFilter(value)}>{title}</button>)}
    </div>
    <p className="list-summary" aria-live="polite">{matches.length} {matches.length === 1 ? "conversation" : "conversations"}</p>
    <div className="conversation-items">
      {matches.map((item) => <button key={item.id} type="button" onClick={() => select(item.id)}
        className={`conversation-item ${thread?.id === item.id ? "selected" : ""}`}
        aria-current={thread?.id === item.id ? "true" : undefined} disabled={busy}>
        <VisitorAvatar name={item.visitor} />
        <span className="item-text">
          <span className="item-meta"><strong>{item.visitor}</strong><time dateTime={item.updatedAt}>{shortDate(item.updatedAt)}</time></span>
          <span className="item-title">{item.title}</span>
          {item.preview && item.preview !== item.title && <span className="item-preview">{item.preview}</span>}
          <StatusTag value={item.status} />
        </span>
      </button>)}
      {matches.length === 0 && <div className="mini-empty">
        <InboxIcon size={20} aria-hidden="true" /><strong>{search || filter !== "all" ? "No matching conversations" : "Your inbox is empty"}</strong>
        <p>{search || filter !== "all" ? "Try another search or filter." : "Start a conversation to test your agent."}</p>
      </div>}
    </div>
  </aside>;
}

type SourceSelection = { messageId: string; index: number };

function TranscriptMessage({ message, visitor, agent, active, pick }: {
  message: Message; visitor: string; agent: string; active: SourceSelection | undefined;
  pick: (selection: SourceSelection, trigger: HTMLButtonElement) => void;
}) {
  const isVisitor = message.role === "visitor";
  const isAgent = message.role === "agent";
  return <article className={`message ${isVisitor ? "visitor" : "reply"}`} id={`message-${message.id}`}>
    {!isVisitor && (isAgent ? <Brand className="speaker-avatar" /> :
      <span className="speaker-avatar operator-avatar"><Headphones size={15} aria-hidden="true" /></span>)}
    <div className="message-inner">
      <div className="message-meta">
        <strong>{isVisitor ? visitor : isAgent ? agent : "Human operator"}</strong>
        {isAgent && <span className="agent-label">Agent</span>}
        {message.createdAt && <time dateTime={message.createdAt}>{time(message.createdAt)}</time>}
      </div>
      <div className="bubble">{isAgent ? message.content.split(/(\[\d+\])/).map((part, offset) => {
        const index = /^\[(\d+)\]$/.test(part) ? Number(part.slice(1, -1)) - 1 : -1;
        const source = message.citations[index];
        return source ? <button type="button" key={offset} className="inline-citation"
          aria-label={`Source ${index + 1}, ${source.name}`} aria-pressed={active?.messageId === message.id && active.index === index}
          aria-controls="conversation-evidence"
          onClick={(event) => pick({ messageId: message.id, index }, event.currentTarget)}>{index + 1}</button> : part;
      }) : message.content}</div>
      {message.outcome === "insufficient" && <span className="reply-meta knowledge-gap"><Headphones size={14} aria-hidden="true" /> Knowledge gap</span>}
      {!!message.citations.length && <div className="reply-meta"><BookOpen size={14} aria-hidden="true" />
        Based on {message.citations.length} {message.citations.length === 1 ? "source" : "sources"}
      </div>}
    </div>
  </article>;
}

function EvidencePanel({ message, index, pick, status, update, openLibrary, busy, agent, back, jumpToReply }: {
  message: Message | undefined; index: number; pick: (value: SourceSelection) => void;
  status: Status; update: (value: Status) => void; openLibrary: () => void; busy: boolean; agent: string;
  back: () => void; jumpToReply: () => void;
}) {
  const citations = message?.citations ?? [];
  const source: Citation | undefined = citations[index];
  return <aside className="evidence-panel" aria-label="Conversation evidence" id="conversation-evidence">
    <div className="evidence-head">
      <button className="icon-button evidence-back" type="button" aria-label="Back to conversation" onClick={back}><ArrowLeft size={18} aria-hidden="true" /></button>
      <span className="small-icon evidence-icon"><BookOpen size={18} aria-hidden="true" /></span>
      <div><h2 id="evidence-title" tabIndex={-1}>Evidence</h2><p>Sources for the selected reply</p></div>
    </div>
    <div className="evidence-content">
      {message && <div className="evidence-reply">
        <Brand /><div><strong>Reply from {agent}</strong><time dateTime={message.createdAt}>{shortDate(message.createdAt)}</time></div>
        <button type="button" onClick={jumpToReply} className="icon-button evidence-jump" aria-label="Jump to cited reply" title="Jump to cited reply">
          <ArrowUpRight size={15} aria-hidden="true" />
        </button>
      </div>}
      <div className="section-line"><h3>Sources cited</h3><span className="count">{citations.length}</span></div>
      {message && source ? <>
        <div className="source-list">
          {citations.map((item, ordinal) => <button key={item.id} type="button" onClick={() => pick({ messageId: message.id, index: ordinal })}
            aria-pressed={index === ordinal} className={`source-item ${index === ordinal ? "selected" : ""}`}>
            <span className="source-number" aria-hidden="true">{ordinal + 1}</span><span><strong>{item.name}</strong>
              <small>{item.page ? `Page ${item.page}` : "Document excerpt"}</small></span>
            <ChevronRight size={15} aria-hidden="true" />
          </button>)}
        </div>
        <figure className="quote" aria-live="polite">
          <figcaption><FileText size={14} aria-hidden="true" /> Evidence excerpt <span>{source.page ? `p. ${source.page}` : `[${index + 1}]`}</span></figcaption>
          <blockquote>{source.excerpt}</blockquote>
        </figure>
      </> : <div className="source-empty"><FileText size={19} aria-hidden="true" />
        <p>{message?.outcome === "insufficient" ? "This reply couldn’t be supported by the knowledge base." : "Sources appear here when the agent cites a document."}</p></div>}
      <button type="button" className="library-link" onClick={openLibrary}>Open knowledge base <ArrowUpRight size={14} aria-hidden="true" /></button>
    </div>
    <div className="conversation-controls">
      <h3>Conversation status</h3>
      <StatusTag value={status} />
      <div className="status-actions">
        {status === "open" && <button className="button secondary" type="button" onClick={() => update("waiting")} disabled={busy}><Headphones size={15} /> Send to human</button>}
        {status !== "resolved" && <button className="button secondary" type="button" onClick={() => update("resolved")} disabled={busy}><CircleCheck size={15} /> Mark resolved</button>}
        {status !== "open" && <button className="button secondary" type="button" onClick={() => update("open")} disabled={busy}><ArrowDownLeft size={15} /> {status === "resolved" ? "Reopen conversation" : "Return to agent"}</button>}
      </div>
    </div>
  </aside>;
}

function Composer({ thread, busy, send }: Pick<InboxProps, "busy" | "send"> & { thread: Thread }) {
  const [draft, setDraft] = useState("");
  const [role, setRole] = useState<"auto" | "operator" | "visitor">("auto");
  const operator = thread.status === "waiting" && role !== "visitor";
  const label = operator ? "Reply as operator" : "Message as visitor";
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = draft.trim();
    if (!value || busy) return;
    setDraft("");
    if (!await send(value, operator)) setDraft(value);
  };
  if (thread.status === "resolved") return <div className="resolved-note"><CircleCheck size={17} /> Conversation resolved. Reopen it to send a reply.</div>;
  return <form className="composer" onSubmit={submit} aria-busy={busy}>
    {thread.status === "waiting" && <div className="role-controls" role="group" aria-label="Reply role">
      <button type="button" aria-pressed={operator} className={operator ? "selected" : ""} onClick={() => setRole("operator")}>Operator</button>
      <button type="button" aria-pressed={!operator} className={!operator ? "selected" : ""} onClick={() => setRole("visitor")}>Visitor</button>
    </div>}
    <div className="compose-box">
      <label className="sr-only" htmlFor="message">{label}</label>
      <textarea id="message" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={1500} rows={2}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        placeholder={operator ? "Write a human reply…" : "Ask a question as the visitor…"} readOnly={busy} />
      <div className="compose-tools"><span className="compose-role">{operator ? <Headphones size={15} aria-hidden="true" /> : <UserRound size={15} aria-hidden="true" />}{operator ? "Human reply" : "Visitor message"}</span><span className="send-controls"><kbd title="Shift + Enter adds a new line">Enter ↵</kbd>
        <button className="button primary send-button" type="submit" disabled={!draft.trim() || busy}><ArrowUp size={16} aria-hidden="true" /> <span>Send</span></button></span>
      </div>
    </div>
  </form>;
}

function ThreadView({ thread, settings, busy, pending, status, send, demo, openLibrary, back, showEvidence, showThread }:
InboxProps & { thread: Thread; back: () => void; showEvidence: () => void; showThread: () => void }) {
  const [selection, setSelection] = useState<SourceSelection>();
  const messageList = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const stickToBottom = useRef(true);
  useEffect(() => {
    const scroll = messageList.current;
    if (scroll && stickToBottom.current) scroll.scrollTop = scroll.scrollHeight;
  }, [thread.messages.length, pending]);
  const lastAnswer = thread.messages.findLast((item) => item.role === "agent");
  const selectedMessage = thread.messages.find((item) => item.id === selection?.messageId) ?? lastAnswer;
  const active = selectedMessage ? { messageId: selectedMessage.id, index: selection?.messageId === selectedMessage.id ? selection.index : 0 } : undefined;
  function openEvidence(button: HTMLButtonElement, next?: SourceSelection) {
    trigger.current = button;
    if (next) setSelection(next);
    showEvidence();
    requestAnimationFrame(() => document.getElementById("evidence-title")?.focus());
  }
  function returnToThread() {
    showThread();
    requestAnimationFrame(() => {
      if (trigger.current?.isConnected) trigger.current.focus();
      else document.getElementById("conversation-title")?.focus();
    });
  }
  function jumpToReply() {
    showThread();
    requestAnimationFrame(() => {
      if (!selectedMessage) return;
      const reply = document.getElementById(`message-${selectedMessage.id}`);
      reply?.querySelector<HTMLButtonElement>(".inline-citation[aria-pressed='true']")?.focus({ preventScroll: true });
      if (!reply?.contains(document.activeElement)) document.getElementById("conversation-title")?.focus({ preventScroll: true });
      reply?.scrollIntoView({ block: "nearest" });
    });
  }

  return <>
    <section className="thread-panel" aria-label="Conversation transcript" id="conversation-transcript">
      <div className="thread-header">
        <button type="button" className="icon-button mobile-back" aria-label="Back to conversations" onClick={back}><ArrowLeft size={19} /></button>
        <VisitorAvatar name={thread.visitor} className="thread-avatar" />
        <div className="thread-heading"><h2 id="conversation-title" tabIndex={-1}>{thread.visitor}</h2><p>{thread.title}</p></div>
        <StatusTag value={thread.status} />
        <button type="button" className="icon-button mobile-evidence" aria-label="Open conversation evidence"
          title="Open conversation evidence" aria-controls="conversation-evidence" onClick={(event) => openEvidence(event.currentTarget)}>
          <BookOpen size={18} aria-hidden="true" />
        </button>
      </div>
      <div className="messages" ref={messageList} aria-label="Messages" onScroll={(event) => {
        const element = event.currentTarget;
        stickToBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 90;
      }}><div className="messages-content">
        <div className="timeline"><span />{thread.messages[0] ?
          <time dateTime={thread.messages[0].createdAt}>{shortDate(thread.messages[0].createdAt).replace(/^\d.*$/, "Today")}</time> :
          "New conversation"}<span /></div>
        {thread.messages.length === 0 && !pending && <div className="thread-empty">
          <span className="empty-icon"><MessageSquare size={23} /></span><h3>Start a conversation</h3>
          <p>Ask about a policy or product covered by your knowledge base.</p>
          {demo && <div className="prompt-list">{prompts.map((prompt) => <button type="button" key={prompt} onClick={() => void send(prompt, false)} disabled={busy}>
            {prompt}<ArrowUpRight size={14} /></button>)}</div>}
        </div>}
        {thread.messages.map((message) => <TranscriptMessage key={message.id} message={message} visitor={thread.visitor}
          agent={settings.name} active={active} pick={(next, button) => openEvidence(button, next)} />)}
        {pending && <>
          <TranscriptMessage message={{ id: "pending", role: "visitor", content: pending.content, createdAt: "", outcome: null, citations: [] }}
            visitor={thread.visitor} agent={settings.name} active={undefined} pick={(next, button) => openEvidence(button, next)} />
          {pending.draft && <TranscriptMessage message={{ id: "stream", role: "agent", content: pending.draft, createdAt: "", outcome: null, citations: [] }}
            visitor={thread.visitor} agent={settings.name} active={undefined} pick={(next, button) => openEvidence(button, next)} />}
        </>}
        <div role="status" className="thread-working">
          {pending ? <><Brand className="processing-mark" /> {pending.draft ? "Streaming reply…" : "Sending message…"}</> : null}
        </div>
      </div></div>
      <Composer thread={thread} busy={busy} send={send} />
    </section>
    <EvidencePanel message={selectedMessage} index={active?.index ?? 0} pick={setSelection} status={thread.status}
      update={status} openLibrary={openLibrary} busy={busy} agent={settings.name} back={returnToThread} jumpToReply={jumpToReply} />
  </>;
}

export function Inbox(props: InboxProps) {
  const [panel, setPanel] = useState<"list" | "thread" | "evidence">("list");
  const inbox = useRef<HTMLDivElement>(null);
  const focusOnOpen = useRef(false);
  const { thread, create, busy, select } = props;

  useEffect(() => {
    if (panel !== "thread" || !thread?.id || !focusOnOpen.current) return;
    focusOnOpen.current = false;
    if (window.matchMedia("(max-width: 720px)").matches) {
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
      inbox.current?.querySelector<HTMLElement>(".search-field input"))?.focus());
  }
  return <div className="inbox-grid" data-panel={thread ? panel : "list"} ref={inbox}>
    <ConversationList {...props} select={(id) => openThread(() => select(id))} create={() => openThread(create)} />
    {thread ? <ThreadView {...props} key={thread.id} thread={thread} back={openList}
      showEvidence={() => setPanel("evidence")} showThread={() => setPanel("thread")} /> :
      <section className="inbox-empty">
        <span className="empty-icon"><MessageSquare size={24} /></span><h2>No conversation selected</h2>
        <p>Start a conversation to see how your agent uses the knowledge base.</p>
        <button className="button primary" type="button" onClick={() => { void openThread(create); }} disabled={busy}><Plus size={17} /> New conversation</button>
      </section>}
  </div>;
}
