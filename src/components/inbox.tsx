import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowDownLeft, ArrowLeft, ArrowUpRight, BookOpen, CircleCheck, CornerDownLeft, FileText, Headphones,
  Inbox as InboxIcon, MessageSquare, Plus, Search, Send, Sparkles,
} from "lucide-react";
import type { Citation, Conversation, Message, Settings, Status, Thread } from "@/lib/contracts";
import { Brand, initials, shortDate, StatusTag, time } from "./ui";

export type Filter = "all" | Status;
const filters: { value: Filter; title: string }[] = [
  { value: "all", title: "All" }, { value: "open", title: "Open" },
  { value: "waiting", title: "Needs human" }, { value: "resolved", title: "Resolved" },
];

const prompts = ["How many days do I have to return an order?", "What is the standard shipping time?", "How do I report a damaged item?"];

interface InboxProps {
  conversations: Conversation[];
  thread: Thread | null;
  settings: Settings;
  demo: boolean;
  busy: boolean;
  pending: { content: string; draft: string } | null;
  select: (id: string) => void;
  create: () => void;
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
      <div className="list-title"><h2>Conversations</h2><span className="count">{conversations.length}</span></div>
      <button type="button" className="icon-button list-create" onClick={create} disabled={busy} aria-label="New conversation"><Plus size={18} /></button>
    </div>
    <label className="search-field">
      <Search size={16} aria-hidden="true" />
      <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search conversations" aria-label="Search conversations" />
    </label>
    <div className="filters" aria-label="Filter conversations">
      {filters.map(({ value, title }) => <button key={value} type="button" className={filter === value ? "selected" : ""}
        aria-pressed={filter === value} onClick={() => setFilter(value)}>{title}</button>)}
    </div>
    <div className="conversation-items">
      {matches.map((item, index) => <button key={item.id} type="button" onClick={() => select(item.id)}
        className={`conversation-item ${thread?.id === item.id ? "selected" : ""}`}
        aria-current={thread?.id === item.id ? "true" : undefined} disabled={busy}>
        <span className={`visitor-avatar color-${index % 3}`}>{initials(item.visitor)}</span>
        <span className="item-text">
          <span className="item-meta"><strong>{item.visitor}</strong><time dateTime={item.updatedAt}>{shortDate(item.updatedAt)}</time></span>
          <span className="item-title">{item.title}</span>
          <StatusTag value={item.status} />
        </span>
      </button>)}
      {matches.length === 0 && <div className="mini-empty">
        <InboxIcon size={20} /><p>{search || filter !== "all" ? "No conversations match." : "Your inbox is empty."}</p>
      </div>}
    </div>
  </aside>;
}

type SourceSelection = { messageId: string; index: number };

function TranscriptMessage({ message, visitor, agent, active, pick }: {
  message: Message; visitor: string; agent: string; active: SourceSelection | undefined;
  pick: (selection: SourceSelection) => void;
}) {
  const isVisitor = message.role === "visitor";
  const isAgent = message.role === "agent";
  return <article className={`message ${isVisitor ? "visitor" : "reply"}`}>
    {!isVisitor && (isAgent ? <Brand className="speaker-avatar" /> :
      <span className="speaker-avatar operator-avatar"><Headphones size={15} /></span>)}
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
          onClick={() => pick({ messageId: message.id, index })}>{index + 1}</button> : part;
      }) : message.content}</div>
      {message.outcome === "insufficient" && <span className="reply-meta"><Headphones size={13} /> Knowledge gap</span>}
      {!!message.citations.length && <div className="reply-meta"><BookOpen size={13} />
        Based on {message.citations.length} {message.citations.length === 1 ? "source" : "sources"}
      </div>}
    </div>
  </article>;
}

function EvidencePanel({ message, index, pick, status, update, openLibrary, busy, sourceRef }: {
  message: Message | undefined; index: number; pick: (value: SourceSelection) => void;
  status: Status; update: (value: Status) => void; openLibrary: () => void; busy: boolean;
  sourceRef: React.RefObject<HTMLElement | null>;
}) {
  const citations = message?.citations ?? [];
  const source: Citation | undefined = citations[index];
  return <aside className="evidence-panel" aria-label="Conversation context" ref={sourceRef}>
    <div className="evidence-head"><span className="small-icon"><BookOpen size={17} /></span><h2>Context</h2></div>
    <div className="evidence-content">
      <div className="section-line"><h3>Sources cited</h3><span className="count">{citations.length}</span></div>
      {message && source ? <>
        <div className="source-list">
          {citations.map((item, ordinal) => <button key={item.id} type="button" onClick={() => pick({ messageId: message.id, index: ordinal })}
            aria-pressed={index === ordinal} className={`source-item ${index === ordinal ? "selected" : ""}`}>
            <span className="source-number">{ordinal + 1}</span><span><strong>{item.name}</strong>
              <small>{item.page ? `Page ${item.page}` : "Document excerpt"}</small></span>
            <ArrowUpRight size={14} aria-hidden="true" />
          </button>)}
        </div>
        <figure className="quote">
          <figcaption><FileText size={14} /> Evidence excerpt</figcaption>
          <blockquote>{source.excerpt}</blockquote>
        </figure>
      </> : <div className="source-empty"><FileText size={19} /><p>Sources appear here when the agent cites a document.</p></div>}
      <button type="button" className="library-link" onClick={openLibrary}>Open knowledge base <ArrowUpRight size={14} /></button>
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
  return <form className="composer" onSubmit={submit}>
    {thread.status === "waiting" && <div className="role-controls" aria-label="Reply role">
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
        placeholder={operator ? "Write a human reply…" : "Ask a question as the visitor…"} disabled={busy} />
      <div className="compose-tools"><span><CornerDownLeft size={13} /> Enter to send</span>
        <button className="button primary send-button" type="submit" disabled={!draft.trim() || busy}><Send size={15} /> <span>Send</span></button>
      </div>
    </div>
  </form>;
}

function ThreadView({ thread, settings, busy, pending, status, send, demo, openLibrary, back }: InboxProps & { thread: Thread; back: () => void }) {
  const [selection, setSelection] = useState<SourceSelection>();
  const messageList = useRef<HTMLDivElement>(null);
  const sourcePanel = useRef<HTMLElement>(null);
  useEffect(() => {
    const scroll = messageList.current;
    if (scroll) scroll.scrollTop = scroll.scrollHeight;
  }, [thread.messages.length, pending]);
  const lastAnswer = thread.messages.findLast((item) => item.role === "agent");
  const selectedMessage = thread.messages.find((item) => item.id === selection?.messageId) ?? lastAnswer;
  const active = selectedMessage ? { messageId: selectedMessage.id, index: selection?.messageId === selectedMessage.id ? selection.index : 0 } : undefined;
  function selectSource(next: SourceSelection) {
    setSelection(next);
    if (window.matchMedia("(max-width: 1100px)").matches) {
      sourcePanel.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }

  return <>
    <section className="thread-panel" aria-label="Conversation transcript">
      <div className="thread-header">
        <button type="button" className="icon-button mobile-back" aria-label="Back to conversations" onClick={back}><ArrowLeft size={19} /></button>
        <span className="visitor-avatar thread-avatar">{initials(thread.visitor)}</span>
        <div className="thread-heading"><h2>{thread.visitor}</h2><p>{thread.title}</p></div>
        <StatusTag value={thread.status} />
      </div>
      <div className="messages" ref={messageList} aria-label="Messages">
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
          agent={settings.name} active={active} pick={selectSource} />)}
        {pending && <>
          <TranscriptMessage message={{ id: "pending", role: "visitor", content: pending.content, createdAt: "", outcome: null, citations: [] }}
            visitor={thread.visitor} agent={settings.name} active={undefined} pick={selectSource} />
          {pending.draft && <TranscriptMessage message={{ id: "stream", role: "agent", content: pending.draft, createdAt: "", outcome: null, citations: [] }}
            visitor={thread.visitor} agent={settings.name} active={undefined} pick={selectSource} />}
        </>}
      </div>
      <div role="status" className="thread-working">
        {pending ? <><Sparkles size={13} /> {pending.draft ? "Streaming reply…" : "Sending message…"}</> : null}
      </div>
      <Composer thread={thread} busy={busy} send={send} />
    </section>
    <EvidencePanel message={selectedMessage} index={active?.index ?? 0} pick={selectSource} status={thread.status}
      update={status} openLibrary={openLibrary} busy={busy} sourceRef={sourcePanel} />
  </>;
}

export function Inbox(props: InboxProps) {
  const [mobileThread, setMobileThread] = useState(false);
  const { thread, create, busy, select } = props;
  return <div className={`inbox-grid ${mobileThread && thread ? "show-mobile-thread" : ""}`}>
    <ConversationList {...props} select={(id) => { setMobileThread(true); select(id); }}
      create={() => { setMobileThread(true); create(); }} />
    {thread ? <ThreadView {...props} key={thread.id} thread={thread} back={() => setMobileThread(false)} /> :
      <section className="inbox-empty">
        <span className="empty-icon"><MessageSquare size={24} /></span><h2>No conversation selected</h2>
        <p>Start a conversation to see how your agent uses the knowledge base.</p>
        <button className="button primary" type="button" onClick={() => { setMobileThread(true); create(); }} disabled={busy}><Plus size={17} /> New conversation</button>
      </section>}
  </div>;
}
