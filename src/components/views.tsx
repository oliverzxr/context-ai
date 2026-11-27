import { useRef, useState, type FormEvent } from "react";
import { BarChart3, BookOpen, Check, FileText, Headphones, Inbox, LoaderCircle, Plus, Sparkles, Trash2, Upload } from "lucide-react";
import type { DocumentRecord, Metrics, Settings } from "@/lib/contracts";
import { shortDate } from "./ui";

export function Library({ documents, upload, remove, busy }: {
  documents: DocumentRecord[]; upload: (file: File) => void; remove: (id: string) => void; busy: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  return <section className="view-panel">
    <div className="view-heading">
      <div><h2>Library</h2><p>Indexed documents the agent can cite in replies.</p></div>
      <input ref={input} className="sr-only" tabIndex={-1} aria-label="Choose a knowledge document" type="file"
        accept=".pdf,.txt,.md,.markdown" onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) upload(file);
          event.target.value = "";
        }} />
      <button type="button" className="button primary" onClick={() => input.current?.click()} disabled={busy}>
        {busy ? <LoaderCircle size={17} className="spin" /> : <Upload size={17} />} Import document
      </button>
    </div>
    <div className="library-guidance"><BookOpen size={17} />
      <p>PDF, TXT, or Markdown up to 2 MB. PDFs must contain selectable text and have at most 25 pages.</p>
    </div>
    {documents.length ? <ul className="docs-list" aria-label="Indexed documents">
      {documents.map((doc) => <li key={doc.id} className="document-row">
        <span className="document-icon"><FileText size={19} /></span>
        <div className="document-title"><h3>{doc.name}</h3><p>{doc.format.toUpperCase()} · {doc.chunks} {doc.chunks === 1 ? "passage" : "passages"}
          {doc.example && <span className="sample-label">Example</span>}</p></div>
        <span className="indexed"><Check size={15} /> Indexed</span>
        <time dateTime={doc.createdAt}>{shortDate(doc.createdAt)}</time>
        {confirm === doc.id ? <div className="confirm-actions">
          <button type="button" className="button secondary" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
          <button type="button" className="button danger" disabled={busy} onClick={() => { remove(doc.id); setConfirm(null); }}>Remove</button>
        </div> : <button type="button" className="icon-button" onClick={() => setConfirm(doc.id)}
          aria-label={`Remove ${doc.name}`} disabled={busy}><Trash2 size={17} /></button>}
      </li>)}
    </ul> : <div className="view-empty"><span className="empty-icon"><FileText size={24} /></span><h3>No documents yet</h3>
      <p>Import a policy, product guide, or FAQ to give your agent evidence to work with.</p></div>}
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
  return <section className="view-panel settings-panel">
    <div className="view-heading"><div><h2>Agent behavior</h2><p>Set how your agent responds and when a human should step in.</p></div></div>
    <form className="settings-form" onSubmit={submit}>
      <div className="field"><label htmlFor="agent-name">Agent name</label>
        <input id="agent-name" maxLength={32} required value={settings.name} onChange={(event) => change({ ...settings, name: event.target.value })} /></div>
      <div className="field"><label htmlFor="agent-instructions">Reply instructions</label>
        <textarea id="agent-instructions" rows={5} maxLength={1200} required value={settings.instructions}
          onChange={(event) => change({ ...settings, instructions: event.target.value })} aria-describedby="instructions-help" />
        <p id="instructions-help">{demo ? "Saved instructions apply when a generative provider is enabled. Demo replies quote matching passages." :
          "Set tone, language, or format. The agent must still cite the knowledge base."}</p></div>
      <label className="toggle-setting"><span className="small-icon"><Headphones size={17} /></span>
        <span><strong>Automatic human handoff</strong><small>Queue the conversation when the agent lacks enough evidence.</small></span>
        <input type="checkbox" checked={settings.autoHandoff} onChange={(event) => change({ ...settings, autoHandoff: event.target.checked })} />
      </label>
      <button className="button primary" type="submit" disabled={!dirty || !settings.name.trim() || !settings.instructions.trim() || busy}>
        <Check size={17} /> Save settings
      </button>
    </form>
  </section>;
}

export function Dashboard({ metrics, loading, retry }: { metrics: Metrics | null; loading: boolean; retry: () => void }) {
  if (!metrics) return <section className="view-panel view-empty">
    <span className="empty-icon"><BarChart3 size={22} /></span><h2>{loading ? "Loading activity" : "Activity unavailable"}</h2>
    {!loading && <button type="button" className="button secondary" onClick={retry}>Try again</button>}
  </section>;
  const responses = metrics.grounded + metrics.insufficient;
  const rate = responses ? Math.round(metrics.grounded / responses * 100) : null;
  const largest = Math.max(1, ...metrics.activity.map(({ count }) => count));
  const figures = [
    { label: "Conversations", count: metrics.total, icon: Inbox, sub: "All inbox conversations" },
    { label: "Needs human", count: metrics.waiting, icon: Headphones, sub: "Currently in the queue" },
    { label: "Resolved", count: metrics.resolved, icon: Check, sub: "Marked resolved" },
    { label: "Grounded replies", count: rate === null ? "—" : `${rate}%`, icon: Sparkles, sub: `${metrics.grounded} of ${responses} agent replies cited evidence` },
  ];
  return <section className="view-panel dashboard">
    <div className="view-heading"><div><h2>Support activity</h2><p>Calculated from conversations and messages in this workspace.</p></div>
      <button type="button" className="button secondary" onClick={retry} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button>
    </div>
    <div className="metric-strip">
      {figures.map(({ label, count, icon: Icon, sub }) => <section className="metric" key={label}>
        <h3><Icon size={16} />{label}</h3><strong>{count}</strong><p>{sub}</p>
      </section>)}
    </div>
    <div className="activity">
      <div className="activity-heading"><div><h3>Message volume</h3><p>Messages per day over the last seven days (UTC).</p></div><span><span /> Messages</span></div>
      <ul className="activity-chart" aria-label="Daily message counts">
        {metrics.activity.map(({ day, count }) => <li key={day}>
          <span className="bar-track"><span className="bar" style={{ height: `${count / largest * 100}%` }}><span>{count}</span></span></span>
          <time dateTime={day}>{new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(day))}</time>
        </li>)}
      </ul>
    </div>
  </section>;
}

export function BootstrapState({ loading, retry }: { loading: boolean; retry: () => void }) {
  return <section className="view-panel view-empty bootstrap">
    <span className="empty-icon">{loading ? <LoaderCircle size={22} className="spin" /> : <Inbox size={22} />}</span>
    <h2>{loading ? "Opening your workspace" : "Workspace unavailable"}</h2>
    {!loading && <button type="button" className="button primary" onClick={retry}><Plus size={16} /> Try again</button>}
  </section>;
}
