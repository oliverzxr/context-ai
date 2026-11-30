import { useRef, useState, type CSSProperties, type DragEvent, type FormEvent } from "react";
import {
  BarChart3, BookOpen, Check, FileCode2, FileText, Headphones, Inbox, LoaderCircle,
  MessageSquare, Plus, RefreshCw, Search, Trash2, Upload, X,
} from "lucide-react";
import { replyLanguages, suggestionLimit, suggestionMaxLength, tones, validSuggestions, type AiConnection, type DocumentRecord, type IndexedDocument, type Metrics, type Mode, type Settings } from "@/lib/contracts";
import { AgentAvatar, Brand, initials, shortDate, StatusTag, SupportContacts } from "./ui";
import { api } from "@/lib/client";
import { useLanguage } from "./language";
import { ConnectionPanel } from "./ai";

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

export function Library({ documents, upload, remove, busy, reindex, generative, canImport, providerDisabled, openAgent }: {
  documents: DocumentRecord[]; upload: (file: File) => Promise<boolean>; remove: (id: string) => void; busy: boolean;
  reindex: () => void; generative: boolean; canImport: boolean; providerDisabled?: boolean; openAgent: () => void;
}) {
  const { t, locale } = useLanguage();
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const reader = useRef<HTMLDialogElement>(null);
  const dragDepth = useRef(0);
  const [confirm, setConfirm] = useState<DocumentRecord | null>(null);
  const [search, setSearch] = useState("");
  const [formatFilter, setFormat] = useState("");
  const [preview, setPreview] = useState<{ id: string; name: string; result?: IndexedDocument; error?: string }>();
  const [dragging, setDragging] = useState(false);
  const [indexing, setIndexing] = useState("");
  const [dropError, setDropError] = useState("");
  const query = search.trim().toLowerCase();
  const filtered = documents.filter(({ name, format }) => (!formatFilter || format === formatFilter) &&
    (name.toLowerCase().includes(query) || format.includes(query)));
  const passages = documents.reduce((total, { chunks }) => total + chunks, 0);

  async function readDocument(doc: DocumentRecord) {
    setPreview({ id: doc.id, name: doc.name });
    reader.current?.showModal();
    try {
      const result = await api<IndexedDocument>(`documents/${doc.id}`);
      setPreview((current) => current?.id === doc.id ? { ...current, result } : current);
    } catch (error) {
      setPreview((current) => current?.id === doc.id ? { ...current, error: error instanceof Error ? error.message :
        t("Unable to open this document.", "Não foi possível abrir o documento.") } : current);
    }
  }

  async function importFile(files: FileList) {
    if (busy || indexing || !files.length || !canImport) return;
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
          <div className="ai-actions">
            {generative && canImport && !!documents.length && <button className="button secondary" type="button" onClick={reindex} disabled={busy || !!indexing}>
              <RefreshCw size={16} aria-hidden="true" /> {t("Reindex passages", "Reindexar passagens")}
            </button>}
            {canImport ? <button className="button primary" type="button" onClick={() => input.current?.click()} disabled={busy || !!indexing}><Upload size={16} aria-hidden="true" /> {t("Import document", "Importar documento")}</button> :
              !providerDisabled && <button className="button secondary" type="button" onClick={openAgent}>{t("Configure Gemini", "Configurar Gemini")}</button>}
          </div>
        </div>
        <ul className="source-shelf">
          {sourceFormats.map((format) => {
            const { icon: Icon, name } = formats[format];
            const count = documents.filter((document) => document.format === format).length;
            return <li key={format} data-format={format}>
              <Icon size={24} aria-hidden="true" /><div><strong>{t(name, format === "txt" ? "Texto" : name)}</strong>
                <small>{count} {count === 1 ? t("document", "documento") : t("documents", "documentos")}</small></div>
            </li>;
          })}
          <li><BookOpen size={24} aria-hidden="true" /><div><strong>{passages}</strong><small>{t("Indexed passages", "Passagens indexadas")}</small></div></li>
        </ul>
      </div>
      <div className="library-toolbar">
        <div><h2 id="library-title">{t("Document library", "Biblioteca de documentos")}</h2>
          <p>{documents.length} {documents.length === 1 ? t("document", "documento") : t("documents", "documentos")}</p></div>
        <div className="data-tools"><label className="search-field"><Search size={16} aria-hidden="true" />
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label={t("Search documents", "Buscar documentos")} placeholder={t("Search documents", "Buscar documentos")} />
        </label><select className="data-filter" aria-label={t("Document format", "Formato do documento")} value={formatFilter} onChange={(event) => setFormat(event.target.value)}>
          <option value="">{t("All formats", "Todos os formatos")}</option>
          {sourceFormats.map((format) => <option key={format} value={format}>{formats[format].label}</option>)}
        </select></div>
      </div>
      {filtered.length ? <table className="documents-table">
        <caption className="sr-only">{t("Indexed documents", "Documentos indexados")}</caption>
        <thead><tr><th scope="col">{t("Document", "Documento")}</th><th className="data-meta" scope="col">{t("Format", "Formato")}</th><th className="data-meta" scope="col">{t("Size", "Tamanho")}</th>
          <th className="data-date" scope="col">{t("Added", "Adicionado")}</th><th scope="col">Status</th>
          <th scope="col"><span className="sr-only">{t("Actions", "Ações")}</span></th></tr></thead>
        <tbody>{filtered.map((doc) => {
          const { label, icon: Icon } = formats[doc.format];
          return <tr key={doc.id}>
            <td><div className="document-cell">
              <span className="document-icon" data-format={doc.format} aria-hidden="true"><Icon size={19} /><small>{label}</small></span>
              <div className="document-title"><h3><button type="button" className="document-preview" onClick={() => void readDocument(doc)}>{doc.name}</button></h3><p>
                {documentSize(doc.size)} <span aria-hidden="true">·</span> {doc.chunks} {doc.chunks === 1 ? t("passage", "passagem") : t("passages", "passagens")}
                <span className="document-mobile-date"><span aria-hidden="true"> · </span><time dateTime={doc.createdAt}>{shortDate(doc.createdAt, locale)}</time></span>
                {doc.example && <span className="sample-label">{t("Example", "Exemplo")}</span>}</p></div>
            </div></td>
            <td className="data-meta"><span className="count">{label}</span></td><td className="data-meta">{documentSize(doc.size)}</td>
            <td className="data-date"><time dateTime={doc.createdAt}>{shortDate(doc.createdAt, locale)}</time></td>
            <td><span className="indexed"><Check size={14} aria-hidden="true" /> {t("Indexed", "Indexado")}</span></td>
            <td><button type="button" className="icon-button remove-document" onClick={() => { setConfirm(doc); dialog.current?.showModal(); }}
              aria-label={t(`Remove ${doc.name}`, `Remover ${doc.name}`)} disabled={busy}><Trash2 size={17} aria-hidden="true" /></button></td>
          </tr>;
        })}</tbody>
      </table> : <div className="view-empty"><span className="empty-icon"><FileText size={23} aria-hidden="true" /></span>
        <h3>{documents.length ? t("No matching documents", "Nenhum documento encontrado") : t("No documents yet", "Nenhum documento ainda")}</h3>
        <p>{documents.length ? t("Try a different name or file format.", "Tente outro nome ou formato.") :
          providerDisabled ? t("Document indexing is unavailable while Gemini is disabled on this instance.", "A indexação está indisponível enquanto o Gemini estiver desativado nesta instância.") :
            !canImport ? t("Connect your Gemini key to import and index documents.", "Conecte sua chave do Gemini para importar e indexar documentos.") :
              t("Import a policy, product guide, or FAQ to give your agent evidence.", "Importe uma política, um guia ou um FAQ para ajudar o agente a responder.")}</p></div>}
    </section>
    {canImport && <aside className="import-bay" aria-labelledby="import-title">
      <h2 id="import-title">{t("Add a source", "Adicionar fonte")}</h2>
      <p>{t("Import reference material the agent can cite.", "Importe materiais de referência que o agente pode citar.")}</p>
      <button type="button" className="drop-zone" data-dragging={dragging} aria-busy={!!indexing} aria-disabled={busy || !!indexing}
        onClick={() => { if (!busy && !indexing) input.current?.click(); }}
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
        <span className="drop-description">{indexing || t("PDF, TXT or Markdown · up to 2 MB", "PDF, TXT ou Markdown · até 2 MB")}</span>
      </button>
      <input ref={input} className="sr-only" tabIndex={-1} aria-label={t("Choose a knowledge document", "Selecionar documento")} type="file"
        accept=".pdf,.txt,.md,.markdown" onChange={(event) => {
          if (event.target.files) void importFile(event.target.files);
          event.target.value = "";
        }} />
      <p className="import-guidance"><BookOpen size={16} aria-hidden="true" /> {t("PDFs require selectable text and can have up to 25 pages.", "PDFs precisam ter texto selecionável e podem ter até 25 páginas.")}</p>
      {indexing && <p className="sr-only" role="status">{t(`Indexing ${indexing}`, `Indexando ${indexing}`)}</p>}
      {dropError && <p className="import-error" role="alert">{dropError}</p>}
    </aside>}
    <dialog className="dialog data-reader" ref={reader} aria-labelledby="reader-title" onClose={() => setPreview(undefined)}>
      <div className="view-heading"><div><h2 id="reader-title">{preview?.name ?? t("Indexed content", "Conteúdo indexado")}</h2>
        <p>{t("Passages stored for retrieval", "Passagens armazenadas para recuperação")}</p></div>
        <button type="button" className="button secondary" onClick={() => reader.current?.close()}>{t("Close", "Fechar")}</button></div>
      <div className="reader-passages">
        {preview?.error ? <p role="alert">{preview.error}</p> : !preview?.result ? <p role="status">{t("Loading passages…", "Carregando passagens…")}</p> :
          preview.result.passages.map((passage) => <article key={passage.position}><h3>{t(`Passage ${passage.position + 1}`, `Passagem ${passage.position + 1}`)}
            {passage.page ? t(` · Page ${passage.page}`, ` · Página ${passage.page}`) : ""}</h3><p>{passage.content}</p></article>)}
      </div>
    </dialog>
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

export function AgentSettings({ initial, mode, busy, save, connection, updateConnection, workspaceName, initialTab = "identity" }: {
  initial: Settings; mode: Mode; busy: boolean; save: (settings: Settings) => Promise<boolean>;
  connection: AiConnection; updateConnection: (value: AiConnection) => void; workspaceName: string; initialTab?: "identity" | "provider";
}) {
  const { t, locale } = useLanguage();
  const demo = mode === "demo";
  const [settings, change] = useState(initial);
  const [baseline, setBaseline] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<"identity" | "style" | "handoff" | "provider">(initialTab);
  const tabList = useRef<HTMLDivElement>(null);
  const [contactError, setContactError] = useState("");
  const nextSuggestion = useRef(initial.profile?.suggestions?.length ?? 0);
  const [suggestions, setSuggestions] = useState(() => (initial.profile?.suggestions ?? []).map((value, id) => ({ id, value })));
  const [invalidSuggestions, setInvalidSuggestions] = useState(false);
  const dirty = JSON.stringify(settings) !== JSON.stringify(baseline) ||
    JSON.stringify(suggestions.map(({ value }) => value)) !== JSON.stringify(baseline.profile?.suggestions ?? []);
  const profile = settings.profile ?? {};
  const edit = (patch: Partial<NonNullable<Settings["profile"]>>) =>
    change((current) => ({ ...current, profile: { ...current.profile, ...patch } }));
  const fallback = profile.fallback ?? (settings.autoHandoff ? "automatic" : "message");
  const displayName = settings.name.trim() || t("Support agent", "Assistente");
  const company = profile.company?.trim() || workspaceName;
  const previewLocale = settings.replyLanguage === "pt-BR" ? "pt-BR" : settings.replyLanguage === "en-US" ? "en" : locale;
  const introduction = previewLocale === "pt-BR" ? `Sou ${displayName}, assistente de atendimento de ${company}.` :
    `I’m ${displayName}, the support assistant at ${company}.`;
  const preview = profile.welcome?.trim() || (profile.introduce ? introduction + " " : "") +
    (previewLocale === "pt-BR" ? "Olá! Como posso ajudar?" : "Hi! How can I help?");
  const sections = [
    ["identity", t("Identity", "Identidade")], ["style", t("Behavior", "Comportamento")],
    ["handoff", t("Human support", "Atendimento humano")], ["provider", t("AI provider", "Provedor de IA")],
  ] as const;
  async function submit(event: FormEvent) {
    event.preventDefault();
    const questions = suggestions.map(({ value }) => value.trim());
    if (!validSuggestions(questions)) {
      setInvalidSuggestions(true);
      setTab("identity");
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>(".agent-suggestions input")?.focus());
      return;
    }
    const contact = profile.contactUrl?.trim() || "";
    const email = profile.supportEmail?.trim() || "";
    const url = URL.parse(contact);
    if ((contact && (url?.protocol !== "https:" || url.username || url.password)) ||
        (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      setContactError(t("Use a valid support email and an HTTPS contact link.", "Informe um e-mail válido e um link de contato HTTPS."));
      setTab("handoff");
      requestAnimationFrame(() => document.getElementById("agent-contact-error")?.focus());
      return;
    }
    setContactError("");
    setSaving(true);
    const normalized = { ...settings, name: settings.name.trim(), autoHandoff: fallback === "automatic",
      instructions: settings.instructions.trim(), profile: { ...profile, company: profile.company?.trim(), welcome: profile.welcome?.trim(),
        fallbackMessage: profile.fallbackMessage?.trim(), supportEmail: email, contactUrl: contact, suggestions: questions } };
    try {
      if (await save(normalized)) {
        change(normalized);
        setBaseline(normalized);
        setSuggestions((items) => items.map((item, index) => ({ ...item, value: questions[index] })));
      }
    }
    finally { setSaving(false); }
  }
  const avatars = [
    { key: "spark", label: "ContextAI", graphic: <Brand /> },
    { key: "message", label: t("Chat bubble", "Balão de chat"), graphic: <MessageSquare size={20} aria-hidden="true" /> },
    { key: "initials", label: t("Use initials", "Usar iniciais"), graphic: <span aria-hidden="true">{initials(displayName)}</span> },
  ] as const;
  return <div className="settings-layout agent-layout" data-agent-tab={tab}>
    <section className="settings-panel" aria-labelledby="agent-behavior">
      <div className="view-heading agent-view-heading"><Brand /><div><h2 id="agent-behavior">{t("Agent identity and behavior", "Identidade e comportamento")}</h2>
        <p>{t("Configure the agent that replies to visitors.", "Configure o agente que responde aos visitantes.")}</p></div></div>
      <div className="agent-toolbar">
        <div className="agent-tabs" ref={tabList} role="tablist" aria-label={t("Agent settings sections", "Seções do agente")}>{sections.map(([id, label], index) =>
          <button type="button" role="tab" key={id} id={`agent-tab-${id}`} aria-selected={tab === id}
            aria-controls={`agent-panel-${id}`} tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}
            onKeyDown={(event) => {
              const last = sections.length - 1;
              const next = event.key === "Home" ? 0 : event.key === "End" ? last :
                event.key === "ArrowRight" ? (index + 1) % sections.length : event.key === "ArrowLeft" ? (index + last) % sections.length : -1;
              if (next < 0) return;
              event.preventDefault();
              setTab(sections[next][0]);
              tabList.current?.querySelectorAll("button")[next].focus();
            }}>{label}</button>)}</div>
        <div className="settings-actions" hidden={tab === "provider" && !dirty}>
          <span>{dirty ? t("Unsaved changes", "Alterações não salvas") : t("Changes saved", "Alterações salvas")}</span>
          <button className="button primary" type="submit" form="agent-form" disabled={!dirty || !settings.name.trim() || busy || saving || !connection.unlocked}>
            {saving ? <LoaderCircle size={16} className="spin" aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}
            {saving ? t("Saving…", "Salvando…") : t("Save settings", "Salvar configurações")}
          </button>
        </div>
      </div>
      <form id="agent-form" className="settings-form" hidden={tab === "provider"} onSubmit={submit} aria-busy={saving} noValidate>
        <div className="agent-panel" id="agent-panel-identity" role="tabpanel" aria-labelledby="agent-tab-identity" hidden={tab !== "identity"}>
        <fieldset className="agent-section"><legend className="sr-only">{t("Identity", "Identidade")}</legend>
          <div className="agent-options">
            <label className="field">{t("Agent name", "Nome do agente")}
              <input maxLength={32} required value={settings.name} readOnly={saving} onChange={(event) => change({ ...settings, name: event.target.value })} /></label>
            <label className="field">{t("Company name", "Nome da empresa")}<input value={profile.company ?? ""} maxLength={64} placeholder={workspaceName}
              onChange={(event) => edit({ company: event.target.value })} aria-describedby="company-default" />
              <small id="company-default">{t("Optional. Uses the workspace name when blank.", "Opcional. Usa o nome do workspace se estiver vazio.")}</small></label>
          </div>
          <fieldset className="agent-avatar-picker">
            <legend>{t("Agent avatar", "Avatar do agente")}</legend>
            {avatars.map(({ key, label, graphic }) => <label className="avatar-choice" key={key} title={label}>
              <input className="sr-only" type="radio" name="agent-avatar" value={key} checked={(profile.avatar ?? "spark") === key}
                onChange={() => edit({ avatar: key })} aria-label={label} />
              {graphic}
            </label>)}
          </fieldset>
          <label className="field">{t("Welcome message", "Mensagem de boas-vindas")}<textarea value={profile.welcome ?? ""} maxLength={240} rows={2}
            placeholder={t("Hi! How can I help?", "Olá! Como posso ajudar?")} onChange={(event) => edit({ welcome: event.target.value })} /></label>
          {profile.welcome?.trim() ?
            <p className="agent-hint">{t("Your welcome message replaces the automatic introduction.", "Sua mensagem de boas-vindas substitui a apresentação automática.")}</p> :
            <label className="agent-check"><input type="checkbox" checked={profile.introduce ?? false} onChange={(event) => edit({ introduce: event.target.checked })} />
              {t("Include the agent’s name in its first greeting", "Incluir o nome do agente no primeiro cumprimento")}</label>}
          <fieldset className="agent-suggestions">
            <legend>{t("Suggested questions", "Sugestões de perguntas")}</legend>
            <p>{t("Add up to four questions, 100 characters each.", "Adicione até quatro perguntas de 100 caracteres cada.")}</p>
            {suggestions.map(({ id, value }, index) => <div className="suggestion-field" key={id}>
              <label className="field"><span className="sr-only">{t(`Suggestion ${index + 1}`, `Sugestão ${index + 1}`)}</span>
                <input maxLength={suggestionMaxLength} value={value} placeholder={t("What is your return policy?", "Qual é a política de devolução?")}
                  onChange={(event) => {
                    setInvalidSuggestions(false);
                    setSuggestions((items) => items.map((item) => item.id === id ? { ...item, value: event.target.value } : item));
                  }} /></label>
              <button className="icon-button" type="button" aria-label={t(`Remove suggestion ${index + 1}`, `Remover sugestão ${index + 1}`)}
                onClick={() => { setInvalidSuggestions(false); setSuggestions((items) => items.filter((item) => item.id !== id)); }}><X size={17} aria-hidden="true" /></button>
            </div>)}
            {suggestions.length < suggestionLimit && <button className="button secondary" type="button" onClick={() => {
              const id = nextSuggestion.current++;
              setSuggestions((items) => [...items, { id, value: "" }]);
            }}><Plus size={16} aria-hidden="true" />{t("Add suggestion", "Adicionar sugestão")}</button>}
            {invalidSuggestions && <p className="import-error" role="alert">{t("Each question must be unique, filled in and at most 100 characters.", "Preencha perguntas diferentes entre si, com até 100 caracteres cada.")}</p>}
          </fieldset>
        </fieldset>
        </div>
        <div className="agent-panel" id="agent-panel-style" role="tabpanel" aria-labelledby="agent-tab-style" hidden={tab !== "style"}>
        <fieldset className="agent-section"><legend className="sr-only">{t("Behavior", "Comportamento")}</legend>
          <div className="agent-options">
          {!demo && <>
          <div className="field"><label htmlFor="agent-tone">{t("Reply tone", "Tom das respostas")}</label>
            <select id="agent-tone" value={settings.tone === "concise" ? "professional" : settings.tone ?? "professional"} disabled={saving} onChange={(event) =>
              change({ ...settings, tone: event.target.value as Settings["tone"] })}>
              {tones.filter((tone) => tone !== "concise").map((value) => <option key={value} value={value}>{value === "professional" ? t("Professional", "Profissional") :
                value === "friendly" ? t("Friendly", "Amigável") : t("Formal", "Formal")}</option>)}
            </select></div>
          <label className="field">{t("Detail", "Detalhamento")}<select value={profile.detail ?? "balanced"} onChange={(event) => edit({ detail: event.target.value as typeof profile.detail })}>
            <option value="brief">{t("Brief", "Breve")}</option><option value="balanced">{t("Balanced", "Equilibrado")}</option><option value="detailed">{t("Detailed", "Detalhado")}</option>
          </select></label></>}
          <div className="field"><label htmlFor="reply-language">{t("Reply language", "Idioma das respostas")}</label>
            <select id="reply-language" value={settings.replyLanguage ?? "auto"} disabled={saving} onChange={(event) =>
              change({ ...settings, replyLanguage: event.target.value as Settings["replyLanguage"] })}>
              {replyLanguages.map((value) => <option key={value} value={value}>{value === "auto" ?
                t("Match visitor", "Idioma do visitante") : value === "pt-BR" ? "Português (Brasil)" : "English (US)"}</option>)}
            </select></div>
        </div>
        <div className="field"><div className="field-title"><label htmlFor="agent-instructions">{t("Reply instructions", "Instruções de resposta")}</label><span aria-hidden="true">{settings.instructions.length}/1200</span></div>
          <textarea id="agent-instructions" rows={4} maxLength={1200} value={settings.instructions} readOnly={saving}
            placeholder={t("Optional. For example, use short sentences and explain unfamiliar terms.", "Opcional. Use frases curtas e explique termos pouco conhecidos.")}
            onChange={(event) => change({ ...settings, instructions: event.target.value })} aria-describedby="instructions-help" />
          <p id="instructions-help">{demo ? t("Saved instructions apply when a generative provider is enabled. Demo replies quote matching passages.", "As instruções se aplicam quando um provedor de IA generativa está ativo. A demonstração cita trechos da base.") :
            t("Set tone, language, or format. The agent must still cite the knowledge base.", "Defina tom, idioma ou formato. O agente continua citando a base de conhecimento.")}</p></div>
        </fieldset>
        </div>
        <div className="agent-panel" id="agent-panel-handoff" role="tabpanel" aria-labelledby="agent-tab-handoff" hidden={tab !== "handoff"}>
        <fieldset className="agent-section"><legend className="sr-only">{t("Human support", "Atendimento humano")}</legend>
          <label className="field">{t("When the agent can’t answer", "Quando o agente não souber responder")}<select value={fallback}
            onChange={(event) => edit({ fallback: event.target.value as typeof profile.fallback })}>
            <option value="automatic">{t("Send to human automatically", "Encaminhar automaticamente")}</option>
            <option value="offer">{t("Offer a human operator", "Oferecer atendimento humano")}</option>
            <option value="message">{t("Reply and keep the conversation open", "Responder e manter a conversa aberta")}</option>
          </select></label>
          <p className="agent-hint">{fallback === "automatic" ? t("The agent confirms that it sent the conversation to the support queue.", "O agente confirma que enviou a conversa para a fila humana.") :
            fallback === "offer" ? t("The visitor chooses whether to join the human support queue.", "O visitante decide se quer entrar na fila humana.") :
              t("The visitor receives a reply and can ask another question or request human support.", "O visitante recebe uma resposta e pode fazer outra pergunta ou pedir atendimento humano.")}</p>
          <label className="field">{t("Optional reply", "Mensagem opcional")}<textarea value={profile.fallbackMessage ?? ""} rows={2} maxLength={400}
            placeholder={t("I couldn’t find an answer to that question.", "Não encontrei uma resposta para essa pergunta.")} onChange={(event) => edit({ fallbackMessage: event.target.value })} /></label>
          <details className="agent-contact" open={!!(profile.supportEmail || profile.contactUrl || contactError) || undefined}>
            <summary>{t("Alternative contact options", "Opções de contato alternativo")}</summary>
            <p className="agent-hint">{t("Visitors can use these options when the agent cannot answer.", "O visitante pode usar esses contatos quando o agente não souber responder.")}</p>
            <div className="agent-options">
              <label className="field">{t("Support email", "E-mail de suporte")}<input type="email" value={profile.supportEmail ?? ""} placeholder="suporte@example.com" maxLength={160} onChange={(event) => edit({ supportEmail: event.target.value })} /></label>
              <label className="field">{t("Contact link (HTTPS)", "Link de contato (HTTPS)")}<input type="url" value={profile.contactUrl ?? ""} placeholder="https://example.com/contact" maxLength={350} onChange={(event) => edit({ contactUrl: event.target.value })} /></label>
            </div>
            {contactError && <p className="import-error" id="agent-contact-error" role="alert" tabIndex={-1}>{contactError}</p>}
          </details>
        </fieldset>
        </div>
      </form>
      <div className="agent-panel agent-provider-panel" id="agent-panel-provider" role="tabpanel" aria-labelledby="agent-tab-provider" hidden={tab !== "provider"}>
        <ConnectionPanel mode={mode} connection={connection} update={updateConnection} />
      </div>
    </section>
    {(tab === "identity" || tab === "handoff") && <div className="settings-secondary">
      {tab === "identity" && <section className="handoff-preview" aria-labelledby="greeting-preview">
        <h2 id="greeting-preview">{t("Chat preview", "Prévia do chat")}</h2>
        <div className="greeting-preview">
          <AgentAvatar name={displayName} avatar={profile.avatar} />
          <div><strong>{displayName}</strong><small>{company}</small></div>
        </div>
        <p className="bubble" lang={profile.welcome?.trim() ? undefined : previewLocale}>{preview}</p>
        {suggestions.some(({ value }) => value.trim()) && <ul className="greeting-suggestions">{suggestions.filter(({ value }) => value.trim()).map(({ id, value }) => <li key={id}>{value}</li>)}</ul>}
      </section>}
      {tab === "handoff" && <section className="handoff-preview" aria-labelledby="preview-heading">
        <h2 id="preview-heading">{t("Handoff preview", "Prévia do encaminhamento")}</h2><p>{t("See how your draft handles a question with no matching evidence.", "Veja o que acontece quando uma pergunta não encontra evidência na base.")}</p>
        <div className="preview-flow" role="status">
          <Brand /><div><strong>{settings.name.trim() || t("Support agent", "Agente de atendimento")}</strong><span>{t("No evidence found", "Nenhuma evidência encontrada")}</span></div>
          <StatusTag value={fallback === "automatic" ? "waiting" : "open"} />
        </div>
        <p>{fallback === "automatic" ? t("The conversation moves to the human queue.", "A conversa entra na fila de atendimento humano.") :
          fallback === "offer" ? t("The conversation stays open until the visitor accepts.", "A conversa fica aberta até o visitante aceitar.") :
            t("The conversation stays open for a follow-up.", "A conversa fica aberta para uma nova mensagem.")}</p>
        {profile.fallbackMessage?.trim() && <p className="bubble">{profile.fallbackMessage}</p>}
        <SupportContacts email={/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.supportEmail ?? "") ? profile.supportEmail : undefined}
          url={URL.parse(profile.contactUrl ?? "")?.protocol === "https:" ? profile.contactUrl : undefined} />
      </section>}
    </div>}
  </div>;
}

function ActivityChart({ activity, timeZone }: Pick<Metrics, "activity" | "timeZone">) {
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
      <div><h3 id="activity-heading">{t("Message volume", "Volume de mensagens")}</h3><p>{t("Messages per day", "Mensagens por dia")} · {timeZone}</p></div>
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
  const open = metrics.total - metrics.waiting - metrics.handling - metrics.resolved;
  const queue = [
    { state: "open", count: open }, { state: "waiting", count: metrics.waiting },
    { state: "handling", count: metrics.handling }, { state: "resolved", count: metrics.resolved },
  ] as const;
  const openShare = metrics.total ? open / metrics.total * 100 : 0;
  const waitingEnd = metrics.total ? (open + metrics.waiting) / metrics.total * 100 : 0;
  const handlingEnd = metrics.total ? (open + metrics.waiting + metrics.handling) / metrics.total * 100 : 0;
  const ring = metrics.total ? `conic-gradient(var(--accent) 0 ${openShare}%, var(--waiting) ${openShare}% ${waitingEnd}%, var(--handling) ${waitingEnd}% ${handlingEnd}%, var(--success) ${handlingEnd}% 100%)` : "var(--divider)";
  const figures = [
    { label: t("Conversations", "Conversas"), count: metrics.total, sub: t("Across all statuses", "Todos os estados") },
    { label: t("Human support", "Atendimento humano"), count: metrics.waiting + metrics.handling,
      sub: t(`${metrics.waiting} waiting · ${metrics.handling} in progress`, `${metrics.waiting} aguardando · ${metrics.handling} em atendimento`) },
    { label: t("Resolved", "Resolvidas"), count: metrics.resolved, sub: t("Closed conversations", "Conversas encerradas") },
  ];
  return <section className="dashboard">
    <div className="dashboard-header"><h2>{t("Support activity", "Atividade de atendimento")}</h2>
      <button type="button" className="button secondary" onClick={retry} disabled={loading}>
        <RefreshCw size={15} className={loading ? "spin" : ""} aria-hidden="true" /> {loading ? t("Refreshing…", "Atualizando…") : t("Refresh", "Atualizar")}
      </button>
    </div>
    <div className="metric-strip">
        {figures.map(({ label, count, sub }) => <section className="metric" key={label}>
          <h3>{label}</h3><strong>{count}</strong><p>{sub}</p>
        </section>)}
        <section className="metric"><h3>{t("Replies with citations", "Respostas com citações")}</h3>
          <strong>{rate === null ? "—" : `${rate}%`}</strong>
          <p>{t(`${metrics.grounded} of ${responses} agent replies cited evidence`, `${metrics.grounded} de ${responses} respostas do agente citaram evidências`)}</p>
        </section>
    </div>
    <div className="insight-grid"><div className="activity-main">
      <ActivityChart activity={metrics.activity} timeZone={metrics.timeZone} />
      <section className="grounding-summary" aria-label={t("Citation coverage", "Cobertura de citações")}>
        <span className="grounding-icon"><BookOpen size={18} aria-hidden="true" /></span>
        <div><h3>{t("Citation coverage", "Cobertura de citações")}</h3>
          <p>{t("Share of agent replies linked to indexed sources.", "Parcela das respostas vinculadas a fontes indexadas.")}</p></div>
        <div className="grounding-value">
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
