import { useRef, useState, type FormEvent } from "react";
import { BarChart3, BookOpen, Check, FileText, Headphones, Inbox, LoaderCircle, RefreshCw, Search, Settings2, Sparkles, Trash2, Upload } from "lucide-react";
import type { DocumentRecord, Metrics, Settings } from "@/lib/contracts";
import { Brand, shortDate, StatusTag } from "./ui";
import { ThemePicker } from "./theme";

export function Library({ documents, upload, remove, busy }: {
  documents: DocumentRecord[]; upload: (file: File) => void; remove: (id: string) => void; busy: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [confirm, setConfirm] = useState<DocumentRecord | null>(null);
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const filtered = documents.filter((document) => document.name.toLowerCase().includes(query) || document.format.includes(query));
  return <section className="view-panel">
    <div className="view-heading">
      <div><h2>Document library</h2><p>{documents.length} indexed {documents.length === 1 ? "document" : "documents"}</p></div>
      <input ref={input} className="sr-only" tabIndex={-1} aria-label="Choose a knowledge document" type="file"
        accept=".pdf,.txt,.md,.markdown" onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) upload(file);
          event.target.value = "";
        }} />
      <button type="button" className="button primary" onClick={() => input.current?.click()} disabled={busy}>
        {busy ? <LoaderCircle size={16} className="spin" aria-hidden="true" /> : <Upload size={16} aria-hidden="true" />} Import document
      </button>
    </div>
    <div className="library-tools">
      <label className="search-field"><Search size={16} aria-hidden="true" />
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search documents" placeholder="Search documents" />
      </label>
      <p><BookOpen size={15} aria-hidden="true" /> PDF, TXT, or Markdown up to 2 MB. PDFs need selectable text and can have up to 25 pages.</p>
    </div>
    {filtered.length ? <table className="documents-table">
      <caption className="sr-only">Indexed documents</caption>
      <thead><tr><th scope="col">Document</th><th scope="col">Status</th><th scope="col">Added</th>
        <th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{filtered.map((doc) => <tr key={doc.id}>
        <td><div className="document-cell">
          <span className="document-icon"><FileText size={18} aria-hidden="true" /></span>
          <div className="document-title"><h3>{doc.name}</h3><p>
            {doc.format.toUpperCase()} <span aria-hidden="true">·</span> {doc.chunks} {doc.chunks === 1 ? "passage" : "passages"}
            {doc.example && <span className="sample-label">Example</span>}</p></div>
        </div></td>
        <td><span className="indexed"><Check size={14} aria-hidden="true" /> Indexed</span></td>
        <td><time dateTime={doc.createdAt}>{shortDate(doc.createdAt)}</time></td>
        <td><button type="button" className="icon-button remove-document" onClick={() => { setConfirm(doc); dialog.current?.showModal(); }}
          aria-label={`Remove ${doc.name}`} disabled={busy}><Trash2 size={17} aria-hidden="true" /></button></td>
      </tr>)}</tbody>
    </table> : <div className="view-empty"><span className="empty-icon"><FileText size={23} aria-hidden="true" /></span>
      <h3>{documents.length ? "No matching documents" : "No documents yet"}</h3>
      <p>{documents.length ? "Try a different name or file format." : "Import a policy, product guide, or FAQ to give your agent evidence."}</p></div>}
    <dialog className="dialog" ref={dialog} aria-labelledby="remove-title" aria-describedby="remove-details" onClose={() => setConfirm(null)}>
      <div className="dialog-body"><span className="empty-icon"><Trash2 size={20} aria-hidden="true" /></span>
        <h2 id="remove-title">Remove document?</h2>
        <p id="remove-details"><strong>{confirm?.name}</strong> will be excluded from future answers. Existing citations retain their excerpts.</p>
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="button" className="button danger" disabled={!confirm || busy} onClick={() => {
            if (confirm) remove(confirm.id);
            dialog.current?.close();
          }}>Remove</button>
        </div>
      </div>
    </dialog>
  </section>;
}

export function AgentSettings({ initial, demo, busy, save }: {
  initial: Settings; demo: boolean; busy: boolean; save: (settings: Settings) => void;
}) {
  const [settings, change] = useState(initial);
  const dirty = settings.name !== initial.name || settings.instructions !== initial.instructions || settings.autoHandoff !== initial.autoHandoff;
  function submit(event: FormEvent) {
    event.preventDefault();
    save(settings);
  }
  return <div className="settings-layout"><section className="view-panel settings-panel">
    <div className="view-heading agent-view-heading"><Brand /><div><h2>Agent behavior</h2>
      <p>Set how the agent replies and when a human should step in.</p></div></div>
    <form className="settings-form" onSubmit={submit}>
      <div className="field"><label htmlFor="agent-name">Agent name</label>
        <input id="agent-name" maxLength={32} required value={settings.name} onChange={(event) => change({ ...settings, name: event.target.value })} /></div>
      <div className="field"><label htmlFor="agent-instructions">Reply instructions</label>
        <textarea id="agent-instructions" rows={5} maxLength={1200} required value={settings.instructions}
          onChange={(event) => change({ ...settings, instructions: event.target.value })} aria-describedby="instructions-help" />
        <p id="instructions-help">{demo ? "Saved instructions apply when a generative provider is enabled. Demo replies quote matching passages." :
          "Set tone, language, or format. The agent must still cite the knowledge base."}</p></div>
      <label className="toggle-setting"><span className="small-icon"><Headphones size={17} aria-hidden="true" /></span>
        <span><strong>Automatic human handoff</strong><small>Queue the conversation when the agent lacks enough evidence.</small></span>
        <input type="checkbox" checked={settings.autoHandoff} onChange={(event) => change({ ...settings, autoHandoff: event.target.checked })} />
      </label>
      <button className="button primary" type="submit" disabled={!dirty || !settings.name.trim() || !settings.instructions.trim() || busy}>
        <Check size={16} aria-hidden="true" /> Save settings
      </button>
    </form>
  </section><ThemePicker /></div>;
}

export function Dashboard({ metrics, loading, retry }: { metrics: Metrics | null; loading: boolean; retry: () => void }) {
  if (!metrics) return <section className="view-panel view-empty">
    <span className="empty-icon">{loading ? <LoaderCircle size={21} className="spin" aria-hidden="true" /> : <BarChart3 size={22} aria-hidden="true" />}</span>
    <h2 role={loading ? "status" : undefined}>{loading ? "Loading activity" : "Activity unavailable"}</h2>
    {!loading && <button type="button" className="button secondary" onClick={retry}>Try again</button>}
  </section>;
  const responses = metrics.grounded + metrics.insufficient;
  const rate = responses ? Math.round(metrics.grounded / responses * 100) : null;
  const largest = Math.max(1, ...metrics.activity.map(({ count }) => count));
  const open = metrics.total - metrics.waiting - metrics.resolved;
  const queue = [
    { state: "open", count: open }, { state: "waiting", count: metrics.waiting }, { state: "resolved", count: metrics.resolved },
  ] as const;
  const figures = [
    { label: "Conversations", count: metrics.total, icon: Inbox, sub: "All inbox conversations" },
    { label: "Needs human", count: metrics.waiting, icon: Headphones, sub: "Currently in the queue" },
    { label: "Resolved", count: metrics.resolved, icon: Check, sub: "Marked resolved" },
    { label: "Grounded replies", count: rate === null ? "—" : `${rate}%`, icon: Sparkles, sub: `${metrics.grounded} of ${responses} agent replies cited evidence` },
  ];
  return <section className="view-panel dashboard">
    <div className="view-heading"><div><h2>Support activity</h2><p>Based on messages and conversations in this workspace.</p></div>
      <button type="button" className="button secondary" onClick={retry} disabled={loading}>
        <RefreshCw size={15} className={loading ? "spin" : ""} aria-hidden="true" /> {loading ? "Refreshing…" : "Refresh"}
      </button>
    </div>
    <div className="metric-strip">
      {figures.map(({ label, count, icon: Icon, sub }) => <section className="metric" key={label}>
        <h3><Icon size={16} aria-hidden="true" />{label}</h3><strong>{count}</strong><p>{sub}</p>
      </section>)}
    </div>
    <div className="insight-grid"><div className="activity">
      <div className="activity-heading"><div><h3>Message volume</h3><p>Daily messages, UTC</p></div><span className="period-label">Last 7 days</span></div>
      <ul className="activity-chart" aria-label="Daily message counts">
        {metrics.activity.map(({ day, count }) => {
          const label = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(day));
          return <li key={day} aria-label={`${label}, ${count} ${count === 1 ? "message" : "messages"}`}>
            <span className="bar-track"><span className={`bar ${count === 0 ? "zero" : count === largest ? "peak" : ""}`} style={{ height: `${count / largest * 100}%` }}>
              <span>{count}</span></span></span><time dateTime={day}>{label}</time>
          </li>;
        })}
      </ul>
    </div><section className="queue-overview" aria-label="Queue breakdown">
      <div className="activity-heading"><div><h3>Queue breakdown</h3><p>Current conversation status</p></div></div>
      {metrics.total ? <div className="queue-bar" aria-hidden="true">
        {queue.map(({ state, count }) => count > 0 && <span key={state} className={state} style={{ flex: count }} />)}
      </div> : null}
      <ul>{queue.map(({ state, count }) => <li key={state}><StatusTag value={state} /><strong>{count}</strong></li>)}</ul>
      <div className="queue-gap"><Settings2 size={15} aria-hidden="true" /> <p><strong>{metrics.insufficient}</strong> {metrics.insufficient === 1 ? "reply" : "replies"} lacked evidence</p></div>
    </section></div>
  </section>;
}

export function BootstrapState({ loading, retry }: { loading: boolean; retry: () => void }) {
  return <section className="view-panel view-empty bootstrap">
    <span className="empty-icon">{loading ? <LoaderCircle size={22} className="spin" aria-hidden="true" /> : <Inbox size={22} aria-hidden="true" />}</span>
    <h2 role={loading ? "status" : undefined}>{loading ? "Opening your workspace" : "Workspace unavailable"}</h2>
    {!loading && <button type="button" className="button primary" onClick={retry}><RefreshCw size={16} aria-hidden="true" /> Try again</button>}
  </section>;
}
