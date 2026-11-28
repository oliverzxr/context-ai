import { useRef, useState, type CSSProperties, type DragEvent, type FormEvent } from "react";
import {
  BarChart3, BookOpen, Check, FileCode2, FileText, Headphones, Inbox, LoaderCircle,
  RefreshCw, Search, Trash2, Upload,
} from "lucide-react";
import type { DocumentRecord, Metrics, Settings } from "@/lib/contracts";
import { Brand, shortDate, StatusTag } from "./ui";
import { ThemePicker } from "./theme";
import { useLanguage } from "./language";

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
  const { t, locale } = useLanguage();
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
      setDropError(t("Import one document at a time.", "Importe um documento por vez."));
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
          <h2>{t("Sources by format", "Fontes por formato")}</h2>
          <span>{t(`${passages} indexed ${passages === 1 ? "passage" : "passages"}`, `${passages} ${passages === 1 ? "passagem indexada" : "passagens indexadas"}`)}</span>
        </div>
        <ul className="source-shelf">
          {sourceFormats.map((format) => {
            const { icon: Icon, label, name } = formats[format];
            const count = documents.filter((document) => document.format === format).length;
            return <li key={format} data-format={format}>
              <div className="source-file-stack" aria-hidden="true"><span /><span /><span><Icon size={22} /><b>{label}</b></span></div>
              <strong>{t(name, format === "txt" ? "Texto" : name)}</strong><small>{count} {count === 1 ? t("document", "documento") : t("documents", "documentos")}</small>
            </li>;
          })}
        </ul>
      </div>
      <div className="library-toolbar">
        <div><h2 id="library-title">{t("Document library", "Biblioteca de documentos")}</h2>
          <p>{documents.length} {documents.length === 1 ? t("document", "documento") : t("documents", "documentos")}</p></div>
        <label className="search-field"><Search size={16} aria-hidden="true" />
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label={t("Search documents", "Buscar documentos")} placeholder={t("Search documents", "Buscar documentos")} />
        </label>
      </div>
      {filtered.length ? <table className="documents-table">
        <caption className="sr-only">{t("Indexed documents", "Documentos indexados")}</caption>
        <thead><tr><th scope="col">{t("Document", "Documento")}</th><th scope="col">{t("Status", "Status")}</th><th scope="col">{t("Added", "Adicionado")}</th>
          <th scope="col"><span className="sr-only">{t("Actions", "Ações")}</span></th></tr></thead>
        <tbody>{filtered.map((doc) => {
          const { label, icon: Icon } = formats[doc.format];
          return <tr key={doc.id}>
            <td><div className="document-cell">
              <span className="document-icon" data-format={doc.format} aria-hidden="true"><Icon size={19} /><small>{label}</small></span>
              <div className="document-title"><h3>{doc.name}</h3><p>
                {documentSize(doc.size)} <span aria-hidden="true">·</span> {doc.chunks} {doc.chunks === 1 ? t("passage", "passagem") : t("passages", "passagens")}
                <span className="document-mobile-date"><span aria-hidden="true"> · </span><time dateTime={doc.createdAt}>{shortDate(doc.createdAt, locale)}</time></span>
                {doc.example && <span className="sample-label">{t("Example", "Exemplo")}</span>}</p></div>
            </div></td>
            <td><span className="indexed"><Check size={14} aria-hidden="true" /> {t("Indexed", "Indexado")}</span></td>
            <td><time dateTime={doc.createdAt}>{shortDate(doc.createdAt, locale)}</time></td>
            <td><button type="button" className="icon-button remove-document" onClick={() => { setConfirm(doc); dialog.current?.showModal(); }}
              aria-label={t(`Remove ${doc.name}`, `Remover ${doc.name}`)} disabled={busy}><Trash2 size={17} aria-hidden="true" /></button></td>
          </tr>;
        })}</tbody>
      </table> : <div className="view-empty"><span className="empty-icon"><FileText size={23} aria-hidden="true" /></span>
        <h3>{documents.length ? t("No matching documents", "Nenhum documento encontrado") : t("No documents yet", "Nenhum documento ainda")}</h3>
        <p>{documents.length ? t("Try a different name or file format.", "Tente outro nome ou formato.") : t("Import a policy, product guide, or FAQ to give your agent evidence.", "Importe uma política, um guia ou um FAQ para ajudar o agente a responder.")}</p></div>}
    </section>
    <aside className="import-bay" aria-labelledby="import-title">
      <h2 id="import-title">{t("Add a source", "Adicionar fonte")}</h2>
      <p>{t("Import reference material the agent can cite.", "Importe materiais de referência que o agente pode citar.")}</p>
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
        <strong>{indexing ? t("Indexing document…", "Indexando documento…") : t("Drop a file here", "Solte um arquivo aqui")}</strong>
        <p>{indexing || t("PDF, TXT or Markdown · up to 2 MB", "PDF, TXT ou Markdown · até 2 MB")}</p>
        <input ref={input} className="sr-only" tabIndex={-1} aria-label={t("Choose a knowledge document", "Selecionar documento")} type="file"
          accept=".pdf,.txt,.md,.markdown" onChange={(event) => {
            if (event.target.files) void importFile(event.target.files);
            event.target.value = "";
          }} />
        <button type="button" className="button primary" onClick={() => input.current?.click()} disabled={busy || !!indexing}>
          {indexing ? <LoaderCircle size={16} className="spin" aria-hidden="true" /> : <Upload size={16} aria-hidden="true" />} {t("Import document", "Importar documento")}
        </button>
      </div>
      <p className="import-guidance"><BookOpen size={16} aria-hidden="true" /> {t("PDFs require selectable text and can have up to 25 pages.", "PDFs precisam ter texto selecionável e podem ter até 25 páginas.")}</p>
      {indexing && <p className="sr-only" role="status">{t(`Indexing ${indexing}`, `Indexando ${indexing}`)}</p>}
      {dropError && <p className="import-error" role="alert">{dropError}</p>}
    </aside>
    <dialog className="dialog" ref={dialog} aria-labelledby="remove-title" aria-describedby="remove-details" onClose={() => setConfirm(null)}>
      <div className="dialog-body"><span className="empty-icon"><Trash2 size={20} aria-hidden="true" /></span>
        <h2 id="remove-title">{t("Remove document?", "Remover documento?")}</h2>
        <p id="remove-details"><strong>{confirm?.name}</strong> {t("will be excluded from future answers. Existing citations retain their excerpts.", "será removido das próximas respostas. As citações anteriores mantêm os trechos.")}</p>
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={() => dialog.current?.close()}>{t("Cancel", "Cancelar")}</button>
          <button type="button" className="button danger" disabled={!confirm || busy} onClick={() => {
            if (confirm) remove(confirm.id);
            dialog.current?.close();
          }}>{t("Remove", "Remover")}</button>
        </div>
      </div>
    </dialog>
  </div>;
}

export function AgentSettings({ initial, demo, busy, save }: {
  initial: Settings; demo: boolean; busy: boolean; save: (settings: Settings) => Promise<boolean>;
}) {
  const { t } = useLanguage();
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
      <div className="view-heading agent-view-heading"><Brand /><div><h2 id="agent-behavior">{t("Agent behavior", "Comportamento do agente")}</h2>
        <p>{t("Configure the agent that replies to visitors.", "Configure o agente que responde aos visitantes.")}</p></div></div>
      <form className="settings-form" onSubmit={submit} aria-busy={saving}>
        <div className="field"><label htmlFor="agent-name">{t("Agent name", "Nome do agente")}</label>
          <input id="agent-name" maxLength={32} required value={settings.name} readOnly={saving} onChange={(event) => change({ ...settings, name: event.target.value })} /></div>
        <div className="field"><div className="field-title"><label htmlFor="agent-instructions">{t("Reply instructions", "Instruções de resposta")}</label><span aria-hidden="true">{settings.instructions.length}/1200</span></div>
          <textarea id="agent-instructions" rows={5} maxLength={1200} required value={settings.instructions} readOnly={saving}
            onChange={(event) => change({ ...settings, instructions: event.target.value })} aria-describedby="instructions-help" />
          <p id="instructions-help">{demo ? t("Saved instructions apply when a generative provider is enabled. Demo replies quote matching passages.", "As instruções se aplicam quando um provedor de IA generativa está ativo. A demonstração cita trechos da base.") :
            t("Set tone, language, or format. The agent must still cite the knowledge base.", "Defina tom, idioma ou formato. O agente continua citando a base de conhecimento.")}</p></div>
        <label className="toggle-setting"><span className="small-icon"><Headphones size={17} aria-hidden="true" /></span>
          <span><strong>{t("Automatic human handoff", "Encaminhamento humano automático")}</strong><small>{t("Queue the conversation when the agent lacks enough evidence.", "Encaminhe a conversa quando o agente não encontrar evidência suficiente.")}</small></span>
          <input type="checkbox" checked={settings.autoHandoff} disabled={saving} onChange={(event) => change({ ...settings, autoHandoff: event.target.checked })} />
          <span className="toggle-track" aria-hidden="true" />
        </label>
        <div className="settings-actions"><span>{dirty ? t("Unsaved changes", "Alterações não salvas") : t("Changes saved", "Alterações salvas")}</span>
          <button className="button primary" type="submit" disabled={!dirty || !settings.name.trim() || !settings.instructions.trim() || busy}>
            {saving ? <LoaderCircle size={16} className="spin" aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}
            {saving ? t("Saving…", "Salvando…") : t("Save settings", "Salvar configurações")}
          </button>
        </div>
      </form>
    </section>
    <div className="settings-secondary">
      <ThemePicker />
      <section className="handoff-preview" aria-labelledby="preview-heading">
        <h2 id="preview-heading">{t("Handoff preview", "Prévia do encaminhamento")}</h2><p>{t("See how your draft handles a question with no matching evidence.", "Veja o que acontece quando uma pergunta não encontra evidência na base.")}</p>
        <div className="preview-flow" role="status">
          <Brand /><div><strong>{settings.name.trim() || t("Support agent", "Agente de atendimento")}</strong><span>{t("No evidence found", "Nenhuma evidência encontrada")}</span></div>
          <StatusTag value={settings.autoHandoff ? "waiting" : "open"} />
        </div>
        <p>{settings.autoHandoff ? t("The conversation moves to the human queue.", "A conversa entra na fila de atendimento humano.") : t("The conversation stays open for a follow-up.", "A conversa fica aberta para uma nova mensagem.")}</p>
      </section>
    </div>
  </div>;
}

function ActivityChart({ activity }: { activity: Metrics["activity"] }) {
  const { t, locale } = useLanguage();
  const [selectedDay, setSelectedDay] = useState("");
  const selected = activity.find(({ day }) => day === selectedDay) ?? activity.at(-1);
  const max = Math.max(1, ...activity.map(({ count }) => count));
  const total = activity.reduce((sum, { count }) => sum + count, 0);
  const axis = Array.from(new Set([max, Math.floor(max * 2 / 3), Math.floor(max / 3), 0]));
  const format = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "UTC" });
  const points = activity.map(({ count }, index) => ({ x: (index + .5) / activity.length * 100, y: 100 - count / max * 100 }));
  const coordinates = points.map(({ x, y }) => `${x}% ${y}%`);
  const area = [`${points[0]?.x ?? 0}% 100%`, ...coordinates, `${points.at(-1)?.x ?? 100}% 100%`].join(", ");
  const trace = [...coordinates, ...points.toReversed().map(({ x, y }) => `${x}% ${y + 1.15}%`)].join(", ");
  return <section className="activity" aria-labelledby="activity-heading">
    <div className="activity-heading">
      <div><h3 id="activity-heading">{t("Message volume", "Volume de mensagens")}</h3><p>{t("Daily messages in UTC", "Mensagens por dia em UTC")}</p></div>
      <span className="period-label">{t("Last 7 days", "Últimos 7 dias")}</span>
    </div>
    <div className="activity-summary"><strong>{total}</strong><span>{t("messages", "mensagens")}</span>
      {selected && <p aria-live="polite"><time dateTime={selected.day}>{format.format(new Date(selected.day))}</time>
        <b>{selected.count} {selected.count === 1 ? t("message", "mensagem") : t("messages", "mensagens")}</b></p>}
    </div>
    <div className="activity-plot">
      <div className="activity-axis" aria-hidden="true">{axis.map((tick) =>
        <span key={tick} style={{ bottom: `${tick / max * 100}%` }}><b>{tick}</b></span>)}</div>
      {points.length > 1 && <div className="activity-profile" aria-hidden="true"
        style={{ "--activity-area": `polygon(${area})`, "--activity-trace": `polygon(${trace})` } as CSSProperties} />}
      <ul className="activity-chart" aria-label={t("Daily message counts", "Mensagens por dia")}>
        {activity.map(({ day, count }) => {
          const label = format.format(new Date(day));
          return <li key={day}><button type="button" aria-label={`${label}, ${count} ${count === 1 ? t("message", "mensagem") : t("messages", "mensagens")}`}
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
  const { t } = useLanguage();
  if (!metrics) return <section className="view-panel view-empty">
    <span className="empty-icon">{loading ? <LoaderCircle size={21} className="spin" aria-hidden="true" /> : <BarChart3 size={22} aria-hidden="true" />}</span>
    <h2 role={loading ? "status" : undefined}>{loading ? t("Loading activity", "Carregando atividade") : t("Activity unavailable", "Atividade indisponível")}</h2>
    {!loading && <button type="button" className="button secondary" onClick={retry}>{t("Try again", "Tentar novamente")}</button>}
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
    { label: t("Conversations", "Conversas"), count: metrics.total, sub: t("Across all statuses", "Todos os estados") },
    { label: t("Waiting for a human", "Aguardando humano"), count: metrics.waiting, sub: t("In the support queue", "Na fila de atendimento") },
    { label: t("Resolved", "Resolvidas"), count: metrics.resolved, sub: t("Closed conversations", "Conversas encerradas") },
  ];
  return <section className="dashboard">
    <div className="dashboard-header"><h2>{t("Support activity", "Atividade de atendimento")}</h2>
      <button type="button" className="button secondary" onClick={retry} disabled={loading}>
        <RefreshCw size={15} className={loading ? "spin" : ""} aria-hidden="true" /> {loading ? t("Refreshing…", "Atualizando…") : t("Refresh", "Atualizar")}
      </button>
    </div>
    <div className="insight-grid"><div className="activity-main">
      <div className="metric-strip">
        {figures.map(({ label, count, sub }) => <section className="metric" key={label}>
          <h3>{label}</h3><strong>{count}</strong><p>{sub}</p>
        </section>)}
      </div>
      <ActivityChart activity={metrics.activity} />
      <section className="grounding-summary" aria-label={t("Grounded replies", "Respostas com evidência")}>
        <span className="grounding-icon"><BookOpen size={18} aria-hidden="true" /></span>
        <div><h3>{t("Grounded replies", "Respostas com evidência")}</h3><p>{t(`${metrics.grounded} of ${responses} agent replies cited evidence`, `${metrics.grounded} de ${responses} respostas do agente citaram evidências`)}</p></div>
        <div className="grounding-value">
          <strong>{rate === null ? "—" : `${rate}%`}</strong>
          <span aria-hidden="true"><i style={{ width: `${rate ?? 0}%` }} /></span>
        </div>
      </section>
    </div>
      <section className="queue-overview" aria-label={t("Queue breakdown", "Distribuição da fila")}>
        <div className="activity-heading"><div><h3>{t("Queue breakdown", "Distribuição da fila")}</h3><p>{t("Current conversation status", "Estado atual das conversas")}</p></div></div>
        <div className="queue-ring" style={{ "--queue-distribution": ring } as CSSProperties} aria-hidden="true"><div><strong>{metrics.total}</strong><span>{t("Total", "Total")}</span></div></div>
        <ul>{queue.map(({ state, count }) => <li key={state}><StatusTag value={state} /><strong>{count}</strong></li>)}</ul>
        <div className="queue-gap"><Headphones size={15} aria-hidden="true" /> <p><strong>{metrics.insufficient}</strong> {metrics.insufficient === 1 ? t("reply lacked evidence", "resposta sem evidência") : t("replies lacked evidence", "respostas sem evidência")}</p></div>
      </section>
    </div>
  </section>;
}

export function BootstrapState({ loading, retry }: { loading: boolean; retry: () => void }) {
  const { t } = useLanguage();
  return <section className="view-panel view-empty bootstrap">
    <span className="empty-icon">{loading ? <LoaderCircle size={22} className="spin" aria-hidden="true" /> : <Inbox size={22} aria-hidden="true" />}</span>
    <h2 role={loading ? "status" : undefined}>{loading ? t("Opening your workspace", "Abrindo o workspace") : t("Workspace unavailable", "Workspace indisponível")}</h2>
    {!loading && <button type="button" className="button primary" onClick={retry}><RefreshCw size={16} aria-hidden="true" /> {t("Try again", "Tentar novamente")}</button>}
  </section>;
}
