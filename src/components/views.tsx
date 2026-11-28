import { useRef, useState, type CSSProperties, type DragEvent, type FormEvent } from "react";
import {
  BarChart3, BookOpen, Check, FileCode2, FileText, Headphones, Inbox, LoaderCircle,
  RefreshCw, Search, Trash2, Upload,
} from "lucide-react";
import type { DocumentRecord, Metrics, Settings } from "@/lib/contracts";
import { Brand, shortDate, StatusTag } from "./ui";
import { ThemePicker } from "./theme";

const formats = {
  md: { label: "MD", name: "Markdown", icon: FileCode2 },
  pdf: { label: "PDF", name: "PDF", icon: BookOpen },
  txt: { label: "TXT", name: "Plain text", icon: FileText },
} satisfies Record<DocumentRecord["format"], { label: string; name: string; icon: typeof FileText }>;

const sourceFormats = ["md", "pdf", "txt"] as const;

function documentSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  return `${new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(bytes / 1024)} KB`;
}

export function Library({ documents, upload, remove, busy }: {
  documents: DocumentRecord[]; upload: (file: File) => Promise<boolean>; remove: (id: string) => void; busy: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const dragDepth = useRef(0);
  const [confirm, setConfirm] = useState<DocumentRecord | null>(null);
  const [search, setSearch] = useState("");
  const [dragging, setDragging] = useState(false);
  const [indexing, setIndexing] = useState("");
  const [dropError, setDropError] = useState("");
  const query = search.trim().toLowerCase();
  const filtered = documents.filter(({ name, format }) => name.toLowerCase().includes(query) || format.includes(query));
  const passages = documents.reduce((total, { chunks }) => total + chunks, 0);

  async function importFile(files: FileList) {
    if (busy || indexing || !files.length) return;
    if (files.length > 1) {
      setDropError("Import one document at a time.");
      return;
    }
    setDropError("");
    const file = files[0];
    setIndexing(file.name);
    try { await upload(file); }
    finally { setIndexing(""); }
  }

  function drop(event: DragEvent) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    void importFile(event.dataTransfer.files);
  }

  return <div className="library-layout">
    <section className="library-register" aria-labelledby="library-title">
      <div className="source-overview">
        <div className="source-overview-header">
          <h2>Sources by format</h2>
          <span>{passages} indexed {passages === 1 ? "passage" : "passages"}</span>
        </div>
        <ul className="source-shelf">
          {sourceFormats.map((format) => {
            const { icon: Icon, label, name } = formats[format];
            const count = documents.filter((document) => document.format === format).length;
            return <li key={format} data-format={format}>
              <div className="source-file-stack" aria-hidden="true"><span /><span /><span><Icon size={22} /><b>{label}</b></span></div>
              <strong>{name}</strong><small>{count} {count === 1 ? "document" : "documents"}</small>
            </li>;
          })}
        </ul>
      </div>
      <div className="library-toolbar">
        <div><h2 id="library-title">Document library</h2>
          <p>{documents.length} {documents.length === 1 ? "document" : "documents"}</p></div>
        <label className="search-field"><Search size={16} aria-hidden="true" />
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search documents" placeholder="Search documents" />
        </label>
      </div>
      {filtered.length ? <table className="documents-table">
        <caption className="sr-only">Indexed documents</caption>
        <thead><tr><th scope="col">Document</th><th scope="col">Status</th><th scope="col">Added</th>
          <th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{filtered.map((doc) => {
          const { label, icon: Icon } = formats[doc.format];
          return <tr key={doc.id}>
            <td><div className="document-cell">
              <span className="document-icon" data-format={doc.format} aria-hidden="true"><Icon size={19} /><small>{label}</small></span>
              <div className="document-title"><h3>{doc.name}</h3><p>
                {documentSize(doc.size)} <span aria-hidden="true">·</span> {doc.chunks} {doc.chunks === 1 ? "passage" : "passages"}
                <span className="document-mobile-date"><span aria-hidden="true"> · </span><time dateTime={doc.createdAt}>{shortDate(doc.createdAt)}</time></span>
                {doc.example && <span className="sample-label">Example</span>}</p></div>
            </div></td>
            <td><span className="indexed"><Check size={14} aria-hidden="true" /> Indexed</span></td>
            <td><time dateTime={doc.createdAt}>{shortDate(doc.createdAt)}</time></td>
            <td><button type="button" className="icon-button remove-document" onClick={() => { setConfirm(doc); dialog.current?.showModal(); }}
              aria-label={`Remove ${doc.name}`} disabled={busy}><Trash2 size={17} aria-hidden="true" /></button></td>
          </tr>;
        })}</tbody>
      </table> : <div className="view-empty"><span className="empty-icon"><FileText size={23} aria-hidden="true" /></span>
        <h3>{documents.length ? "No matching documents" : "No documents yet"}</h3>
        <p>{documents.length ? "Try a different name or file format." : "Import a policy, product guide, or FAQ to give your agent evidence."}</p></div>}
    </section>
    <aside className="import-bay" aria-labelledby="import-title">
      <h2 id="import-title">Add a source</h2>
      <p>Import reference material the agent can cite.</p>
      <div className="drop-zone" data-dragging={dragging} aria-busy={!!indexing}
        onDragEnter={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          dragDepth.current++;
          if (!busy) setDragging(true);
        }}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = busy ? "none" : "copy";
        }}
        onDragLeave={() => {
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (!dragDepth.current) setDragging(false);
        }}
        onDrop={drop}>
        <span className="import-symbol" aria-hidden="true"><Upload size={24} /></span>
        <strong>{indexing ? "Indexing document…" : "Drop a file here"}</strong>
        <p>{indexing || "PDF, TXT or Markdown · up to 2 MB"}</p>
        <input ref={input} className="sr-only" tabIndex={-1} aria-label="Choose a knowledge document" type="file"
          accept=".pdf,.txt,.md,.markdown" onChange={(event) => {
            if (event.target.files) void importFile(event.target.files);
            event.target.value = "";
          }} />
        <button type="button" className="button primary" onClick={() => input.current?.click()} disabled={busy || !!indexing}>
          {indexing ? <LoaderCircle size={16} className="spin" aria-hidden="true" /> : <Upload size={16} aria-hidden="true" />} Import document
        </button>
      </div>
      <p className="import-guidance"><BookOpen size={16} aria-hidden="true" /> PDFs require selectable text and can have up to 25 pages.</p>
      {indexing && <p className="sr-only" role="status">Indexing {indexing}</p>}
      {dropError && <p className="import-error" role="alert">{dropError}</p>}
    </aside>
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
  </div>;
}

export function AgentSettings({ initial, demo, busy, save }: {
  initial: Settings; demo: boolean; busy: boolean; save: (settings: Settings) => Promise<boolean>;
}) {
  const [settings, change] = useState(initial);
  const [saving, setSaving] = useState(false);
  const dirty = settings.name !== initial.name || settings.instructions !== initial.instructions || settings.autoHandoff !== initial.autoHandoff;
  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try { await save(settings); }
    finally { setSaving(false); }
  }
  return <div className="settings-layout">
    <section className="settings-panel" aria-labelledby="agent-behavior">
      <div className="view-heading agent-view-heading"><Brand /><div><h2 id="agent-behavior">Agent behavior</h2>
        <p>Configure the agent that replies to visitors.</p></div></div>
      <form className="settings-form" onSubmit={submit} aria-busy={saving}>
        <div className="field"><label htmlFor="agent-name">Agent name</label>
          <input id="agent-name" maxLength={32} required value={settings.name} readOnly={saving} onChange={(event) => change({ ...settings, name: event.target.value })} /></div>
        <div className="field"><div className="field-title"><label htmlFor="agent-instructions">Reply instructions</label><span aria-hidden="true">{settings.instructions.length}/1200</span></div>
          <textarea id="agent-instructions" rows={5} maxLength={1200} required value={settings.instructions} readOnly={saving}
            onChange={(event) => change({ ...settings, instructions: event.target.value })} aria-describedby="instructions-help" />
          <p id="instructions-help">{demo ? "Saved instructions apply when a generative provider is enabled. Demo replies quote matching passages." :
            "Set tone, language, or format. The agent must still cite the knowledge base."}</p></div>
        <label className="toggle-setting"><span className="small-icon"><Headphones size={17} aria-hidden="true" /></span>
          <span><strong>Automatic human handoff</strong><small>Queue the conversation when the agent lacks enough evidence.</small></span>
          <input type="checkbox" checked={settings.autoHandoff} disabled={saving} onChange={(event) => change({ ...settings, autoHandoff: event.target.checked })} />
          <span className="toggle-track" aria-hidden="true" />
        </label>
        <div className="settings-actions"><span>{dirty ? "Unsaved changes" : "Changes saved"}</span>
          <button className="button primary" type="submit" disabled={!dirty || !settings.name.trim() || !settings.instructions.trim() || busy}>
            {saving ? <LoaderCircle size={16} className="spin" aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}
            {saving ? "Saving…" : "Save settings"}
          </button>
        </div>
      </form>
    </section>
    <div className="settings-secondary">
      <ThemePicker />
      <section className="handoff-preview" aria-labelledby="preview-heading">
        <h2 id="preview-heading">Handoff preview</h2><p>See how your draft handles a question with no matching evidence.</p>
        <div className="preview-flow" role="status">
          <Brand /><div><strong>{settings.name.trim() || "Support agent"}</strong><span>No evidence found</span></div>
          <StatusTag value={settings.autoHandoff ? "waiting" : "open"} />
        </div>
        <p>{settings.autoHandoff ? "The conversation moves to the human queue." : "The conversation stays open for a follow-up."}</p>
      </section>
    </div>
  </div>;
}

function ActivityChart({ activity }: { activity: Metrics["activity"] }) {
  const [selectedDay, setSelectedDay] = useState("");
  const selected = activity.find(({ day }) => day === selectedDay) ?? activity.at(-1);
  const max = Math.max(1, ...activity.map(({ count }) => count));
  const total = activity.reduce((sum, { count }) => sum + count, 0);
  const axis = Array.from(new Set([max, Math.floor(max * 2 / 3), Math.floor(max / 3), 0]));
  const format = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
  const points = activity.map(({ count }, index) => ({ x: (index + .5) / activity.length * 100, y: 100 - count / max * 100 }));
  const coordinates = points.map(({ x, y }) => `${x}% ${y}%`);
  const area = [`${points[0]?.x ?? 0}% 100%`, ...coordinates, `${points.at(-1)?.x ?? 100}% 100%`].join(", ");
  const trace = [...coordinates, ...points.toReversed().map(({ x, y }) => `${x}% ${y + 1.15}%`)].join(", ");
  return <section className="activity" aria-labelledby="activity-heading">
    <div className="activity-heading">
      <div><h3 id="activity-heading">Message volume</h3><p>Daily messages in UTC</p></div>
      <span className="period-label">Last 7 days</span>
    </div>
    <div className="activity-summary"><strong>{total}</strong><span>messages</span>
      {selected && <p aria-live="polite"><time dateTime={selected.day}>{format.format(new Date(selected.day))}</time>
        <b>{selected.count} {selected.count === 1 ? "message" : "messages"}</b></p>}
    </div>
    <div className="activity-plot">
      <div className="activity-axis" aria-hidden="true">{axis.map((tick) =>
        <span key={tick} style={{ bottom: `${tick / max * 100}%` }}><b>{tick}</b></span>)}</div>
      {points.length > 1 && <div className="activity-profile" aria-hidden="true"
        style={{ "--activity-area": `polygon(${area})`, "--activity-trace": `polygon(${trace})` } as CSSProperties} />}
      <ul className="activity-chart" aria-label="Daily message counts">
        {activity.map(({ day, count }) => {
          const label = format.format(new Date(day));
          return <li key={day}><button type="button" aria-label={`${label}, ${count} ${count === 1 ? "message" : "messages"}`}
            aria-pressed={selected?.day === day} onClick={() => setSelectedDay(day)}>
            <span className="point-track"><span className="activity-point" style={{ bottom: `${count / max * 100}%` }} /></span>
            <time dateTime={day}>{label}</time>
          </button></li>;
        })}
      </ul>
    </div>
  </section>;
}

export function Dashboard({ metrics, loading, retry }: { metrics: Metrics | null; loading: boolean; retry: () => void }) {
  if (!metrics) return <section className="view-panel view-empty">
    <span className="empty-icon">{loading ? <LoaderCircle size={21} className="spin" aria-hidden="true" /> : <BarChart3 size={22} aria-hidden="true" />}</span>
    <h2 role={loading ? "status" : undefined}>{loading ? "Loading activity" : "Activity unavailable"}</h2>
    {!loading && <button type="button" className="button secondary" onClick={retry}>Try again</button>}
  </section>;
  const responses = metrics.grounded + metrics.insufficient;
  const rate = responses ? Math.round(metrics.grounded / responses * 100) : null;
  const open = metrics.total - metrics.waiting - metrics.resolved;
  const queue = [
    { state: "open", count: open }, { state: "waiting", count: metrics.waiting }, { state: "resolved", count: metrics.resolved },
  ] as const;
  const openShare = metrics.total ? open / metrics.total * 100 : 0;
  const waitingEnd = metrics.total ? (open + metrics.waiting) / metrics.total * 100 : 0;
  const ring = metrics.total ? `conic-gradient(var(--chart) 0 ${openShare}%, var(--waiting) ${openShare}% ${waitingEnd}%, var(--success) ${waitingEnd}% 100%)` : "var(--divider)";
  const figures = [
    { label: "Conversations", count: metrics.total, sub: "Across all statuses" },
    { label: "Waiting for a human", count: metrics.waiting, sub: "In the support queue" },
    { label: "Resolved", count: metrics.resolved, sub: "Closed conversations" },
  ];
  return <section className="dashboard">
    <div className="dashboard-header"><h2>Support activity</h2>
      <button type="button" className="button secondary" onClick={retry} disabled={loading}>
        <RefreshCw size={15} className={loading ? "spin" : ""} aria-hidden="true" /> {loading ? "Refreshing…" : "Refresh"}
      </button>
    </div>
    <div className="insight-grid"><div className="activity-main">
      <div className="metric-strip">
        {figures.map(({ label, count, sub }) => <section className="metric" key={label}>
          <h3>{label}</h3><strong>{count}</strong><p>{sub}</p>
        </section>)}
      </div>
      <ActivityChart activity={metrics.activity} />
      <section className="grounding-summary" aria-label="Grounded replies">
        <span className="grounding-icon"><BookOpen size={18} aria-hidden="true" /></span>
        <div><h3>Grounded replies</h3><p>{metrics.grounded} of {responses} agent replies cited evidence</p></div>
        <div className="grounding-value">
          <strong>{rate === null ? "—" : `${rate}%`}</strong>
          <span aria-hidden="true"><i style={{ width: `${rate ?? 0}%` }} /></span>
        </div>
      </section>
    </div>
      <section className="queue-overview" aria-label="Queue breakdown">
        <div className="activity-heading"><div><h3>Queue breakdown</h3><p>Current conversation status</p></div></div>
        <div className="queue-ring" style={{ "--queue-distribution": ring } as CSSProperties} aria-hidden="true"><div><strong>{metrics.total}</strong><span>Total</span></div></div>
        <ul>{queue.map(({ state, count }) => <li key={state}><StatusTag value={state} /><strong>{count}</strong></li>)}</ul>
        <div className="queue-gap"><Headphones size={15} aria-hidden="true" /> <p><strong>{metrics.insufficient}</strong> {metrics.insufficient === 1 ? "reply" : "replies"} lacked evidence</p></div>
      </section>
    </div>
  </section>;
}

export function BootstrapState({ loading, retry }: { loading: boolean; retry: () => void }) {
  return <section className="view-panel view-empty bootstrap">
    <span className="empty-icon">{loading ? <LoaderCircle size={22} className="spin" aria-hidden="true" /> : <Inbox size={22} aria-hidden="true" />}</span>
    <h2 role={loading ? "status" : undefined}>{loading ? "Opening your workspace" : "Workspace unavailable"}</h2>
    {!loading && <button type="button" className="button primary" onClick={retry}><RefreshCw size={16} aria-hidden="true" /> Try again</button>}
  </section>;
}
