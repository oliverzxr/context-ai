"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, BarChart3, BookOpen, ChevronDown, CircleHelp, FlaskConical, Layers2, MessageSquareMore, PanelLeftClose, PanelLeftOpen, Plug, Search, Settings2, Sparkles, Zap } from "lucide-react";
import type { AiConnection, Conversation, DocumentRecord, Metrics, Settings, Status, Thread, Workspace, WorkspaceAccount } from "@/lib/contracts";
import { api, loadWorkspace, streamMessage, workspaceError } from "@/lib/client";
import { Inbox } from "./inbox";
import { Brand, initials, Notice } from "./ui";
import { useThemeEnvironment } from "./theme";
import { PreferencesView, usePreferences } from "./preferences";
import { Playground } from "./ai";
import { LanguageProvider, useLanguage } from "./language";
import { AgentSettings, BootstrapState, Dashboard, Library } from "./views";
import { Integrations } from "./integrations";

const navigation = {
  inbox: { title: ["Inbox", "Inbox"], heading: ["Inbox", "Inbox"], icon: MessageSquareMore,
    description: ["Chat, resolve, and track conversations with AI-assisted support.", "Converse, resolva e acompanhe os atendimentos com o suporte assistido por IA."] },
  knowledge: { title: ["Data", "Dados"], heading: ["Data", "Dados"], icon: BookOpen,
    description: ["Manage the documents your agent can cite in a reply.", "Gerencie os documentos que o agente pode citar nas respostas."] },
  insights: { title: ["Insights", "Insights"], heading: ["Insights", "Insights"], icon: BarChart3,
    description: ["Track support activity and how often the agent finds evidence.", "Acompanhe o atendimento e o uso de evidências nas respostas."] },
  agent: { title: ["Agent settings", "Agente"], heading: ["Agent settings", "Configurações do agente"], icon: Sparkles,
    description: ["Configure the support agent and your workspace appearance.", "Configure o agente que atende seus clientes."] },
  playground: { title: ["Playground", "Playground"], heading: ["Playground", "Playground"], icon: FlaskConical,
    description: ["Test the agent against indexed sources in an isolated session.", "Teste o agente com fontes indexadas em uma sessão isolada."] },
  integrations: { title: ["Integrations", "Integrações"], heading: ["Integrations", "Integrações"], icon: Plug,
    description: ["Connect the website chat to your support inbox.", "Conecte o chat do site ao Inbox de atendimento."] },
  preferences: { title: ["Settings", "Configurações"], heading: ["Settings", "Configurações"], icon: Settings2,
    description: ["Choose the language and appearance of your workspace.", "Escolha o idioma e a aparência do workspace."] },
} as const;
type View = keyof typeof navigation;

export function WorkspaceApp() {
  return <LanguageProvider><WorkspaceContent /></LanguageProvider>;
}

function WorkspaceContent() {
  const { t, locale } = useLanguage();
  const preferences = usePreferences();
  useThemeEnvironment();
  const [view, setView] = useState<View>("inbox");
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [booting, setBooting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<{ content: string; draft: string } | null>(null);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [search, setSearch] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInput.current?.focus();
      }
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  useEffect(() => {
    let active = true;
    loadWorkspace().then(
      (data) => { if (active) { setWorkspace(data); setBooting(false); } },
      (failure: Error) => { if (active) { setError(workspaceError(failure, document.documentElement.lang)); setBooting(false); } },
    );
    return () => { active = false; };
  }, []);

  const canPollWeb = workspace?.mode === "demo" && view === "inbox" && !busy;
  const selectedWebThread = workspace?.thread?.visitor === "Web visitor" ? workspace.thread.id : undefined;
  useEffect(() => {
    if (!canPollWeb) return;
    let active = true;
    let running = false;
    async function refreshWeb() {
      if (document.hidden || running) return;
      running = true;
      try {
        const [conversations, thread] = await Promise.all([
          api<Conversation[]>("conversations"),
          selectedWebThread ? api<Thread>(`conversations/${selectedWebThread}`) : undefined,
        ]);
        if (active) setWorkspace((current) => current && ({
          ...current, conversations, thread: thread && thread.id === current.thread?.id ? thread : current.thread,
        }));
      } catch { /* Keep the last loaded queue during a temporary polling failure. */ }
      finally { running = false; }
    }
    const interval = window.setInterval(() => void refreshWeb(), 6_000);
    window.addEventListener("focus", refreshWeb);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshWeb);
    };
  }, [canPollWeb, selectedWebThread]);

  function describeError(failure: unknown) {
    setError(workspaceError(failure, locale));
  }

  async function retry() {
    setBooting(true);
    setError("");
    try { setWorkspace(await loadWorkspace()); }
    catch (failure) { describeError(failure); }
    finally { setBooting(false); }
  }

  async function run(action: () => Promise<void>) {
    if (busy) return false;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      return true;
    } catch (failure) {
      describeError(failure);
      return false;
    } finally {
      setBusy(false);
    }
  }

  function recordThread(thread: Thread) {
    const { id, title, visitor, status, preview, updatedAt, archivedAt } = thread;
    const item: Conversation = { id, title, visitor, status, preview, updatedAt, archivedAt };
    setWorkspace((current) => current && ({
      ...current, thread, conversations: [item, ...current.conversations.filter((conversation) => conversation.id !== id)]
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    }));
  }

  async function refreshMetrics() {
    setMetricsLoading(true);
    setError("");
    try { setMetrics(await api<Metrics>(`metrics?timeZone=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")}`)); }
    catch (failure) { describeError(failure); }
    finally { setMetricsLoading(false); }
  }

  function navigate(next: View, focus = true) {
    setView(next);
    setNotice("");
    setError("");
    if (next === "insights") void refreshMetrics();
    if (focus) requestAnimationFrame(() => document.getElementById("page-title")?.focus({ preventScroll: true }));
  }

  function select(id: string) {
    if (id === workspace?.thread?.id) return Promise.resolve(true);
    return run(async () => { recordThread(await api<Thread>(`conversations/${id}`)); });
  }

  function create() {
    return run(async () => { recordThread(await api<Thread>("conversations", "POST")); });
  }

  async function send(content: string, operator: boolean) {
    const thread = workspace?.thread;
    if (!thread) return false;
    return run(async () => {
      if (operator) {
        recordThread(await api<Thread>(`conversations/${thread.id}/operator-reply`, "POST", { content }));
        return;
      }
      setPending({ content, draft: "" });
      try {
        recordThread(await streamMessage(thread.id, content, (text) => {
          setPending((current) => current && { ...current, draft: current.draft + text });
        }));
      } finally { setPending(null); }
    });
  }

  function updateStatus(status: Status) {
    const id = workspace?.thread?.id;
    if (!id) return;
    void run(async () => {
      recordThread(await api<Thread>(`conversations/${id}/status`, "PATCH", { status }));
      setNotice(status === "waiting" ? t("Conversation added to the human queue.", "Conversa encaminhada para a fila humana.") :
        status === "handling" ? t("Conversation assigned to human support.", "Conversa assumida pelo atendimento humano.") :
        status === "resolved" ? t("Conversation marked resolved.", "Conversa marcada como resolvida.") :
          t("Conversation returned to the agent.", "Conversa devolvida ao agente."));
    });
  }

  function archiveConversation(archived: boolean) {
    const id = workspace?.thread?.id;
    if (!id) return;
    void run(async () => {
      recordThread(await api<Thread>(`conversations/${id}/archive`, "PATCH", { archived }));
      setNotice(archived ? t("Conversation moved to the archive.", "Conversa arquivada.") :
        t("Conversation restored to the inbox.", "Conversa restaurada para a fila."));
    });
  }

  function upload(file: File) {
    return run(async () => {
      const body = new FormData();
      body.set("file", file);
      const document = await api<DocumentRecord>("documents", "POST", body);
      setWorkspace((current) => current && ({ ...current, documents: [document, ...current.documents] }));
      setNotice(t(`Indexed ${document.name}.`, `${document.name} indexado.`));
    });
  }

  function remove(id: string) {
    void run(async () => {
      await api(`documents/${id}`, "DELETE");
      setWorkspace((current) => current && ({ ...current, documents: current.documents.filter((item) => item.id !== id) }));
      setNotice(t("Document removed from retrieval.", "Documento removido da base de conhecimento."));
    });
  }

  function reindex() {
    void run(async () => {
      const { count } = await api<{ count: number }>("documents/reindex", "POST");
      setNotice(count ? t(`${count} passages reindexed.`, `${count} passagens reindexadas.`) :
        t("All indexed passages already use the current model.", "As passagens já usam o modelo atual."));
    });
  }

  function updateConnection(ai: AiConnection) {
    setWorkspace((current) => current && ({ ...current, ai }));
  }

  function save(settings: Settings) {
    return run(async () => {
      const saved = await api<Settings>("settings", "PUT", settings);
      setWorkspace((current) => current && ({ ...current, settings: saved }));
      setNotice(t("Agent settings saved.", "Configurações do agente salvas."));
    });
  }

  function updateProfile(patch: Partial<Omit<WorkspaceAccount, "email">>) {
    return run(async () => {
      const saved = await api<Omit<WorkspaceAccount, "email">>("profile", "PATCH", patch);
      setWorkspace((current) => current?.account ? { ...current, account: { ...current.account, ...saved } } : current);
    });
  }

  const mode = workspace?.mode;
  const demo = mode === "demo";
  const viewInfo = navigation[view];
  const conversations = workspace?.conversations ?? [];
  const activeCount = conversations.filter(({ archivedAt }) => !archivedAt).length;
  const waiting = conversations.filter((item) => item.status === "waiting").length;
  const resolved = conversations.filter((item) => item.status === "resolved").length;
  const accountName = workspace?.account?.workspaceName;
  const workspaceMark = workspace?.account?.workspaceMark ?? "layers";
  const workspaceName = accountName === "My workspace" ? t("My workspace", "Meu workspace") :
    accountName ?? (demo ? "Fieldwork Supply" : t("Support workspace", "Workspace de atendimento"));
  return <div className="app-shell" data-view={view} data-density={preferences.compact ? "compact" : "comfortable"} data-rail={railCollapsed ? "compact" : "full"}>
    <a className="skip-link" href="#main">{t("Skip to content", "Ir para o conteúdo")}</a>
    <aside className="sidebar">
      <div className="brand-row">
        <div className="brand" aria-label="ContextAI"><Brand /><span>Context<span>AI</span></span></div>
        <button className="icon-button rail-toggle" type="button" aria-controls="workspace-nav" aria-expanded={!railCollapsed}
          aria-label={railCollapsed ? t("Expand sidebar", "Expandir menu") : t("Collapse sidebar", "Recolher menu")}
          title={railCollapsed ? t("Expand sidebar", "Expandir menu") : t("Collapse sidebar", "Recolher menu")}
          onClick={() => setRailCollapsed((collapsed) => !collapsed)}>
          {railCollapsed ? <PanelLeftOpen size={16} aria-hidden="true" /> : <PanelLeftClose size={16} aria-hidden="true" />}
        </button>
      </div>
      {mode && <details className="workspace-switch">
        <summary className="workspace-label" title={workspaceName}>
          <span className="workspace-mark" data-mark={workspaceMark} aria-hidden="true">
            {workspaceMark === "initials" ? initials(workspaceName) : workspaceMark === "message" ? <MessageSquareMore size={16} /> : <Layers2 size={16} />}
          </span>
          <span className="workspace-identity"><strong>{workspaceName}</strong><small>{t("Customer support", "Suporte ao cliente")}</small></span>
          <ChevronDown className="workspace-chevron" size={14} aria-hidden="true" />
        </summary>
        <div className="workspace-details">
          <strong>{workspaceName}</strong>
          <p>{demo ? t("Fictional customers and example documents for exploring ContextAI.", "Clientes fictícios e documentos de exemplo para explorar o ContextAI.") : workspace?.account ?
            t("Private workspace", "Workspace privado") :
            t("Documents and conversations are tied to this browser session.", "Documentos e conversas vinculados a esta sessão do navegador.")}</p>
        </div>
      </details>}
      <p className="nav-heading">Workspace</p>
      <nav className="nav" id="workspace-nav" aria-label="Workspace">
        {(Object.keys(navigation) as View[]).map((key) => {
          const { icon: Icon, title } = navigation[key];
          return <button type="button" key={key} className={view === key ? "selected" : ""} aria-current={view === key ? "page" : undefined}
            title={t(title[0], title[1])}
            onClick={() => navigate(key)} disabled={busy || !workspace}><Icon size={20} aria-hidden="true" /><span className="nav-label">{t(title[0], title[1])}</span>
            {key === "inbox" && activeCount > 0 && <span className="nav-count">{activeCount}</span>}
          </button>;
        })}
      </nav>
      <div className="sidebar-footer">
        {mode && <div className="sidebar-queue">
          <Zap size={19} aria-hidden="true" /><div>
            <strong>{demo ? t("Demo workspace", "Workspace demonstrativo") : t("Support queue", "Fila de atendimento")}</strong>
            <p>{t(`${waiting} awaiting human · ${resolved} resolved`, `${waiting} na fila humana · ${resolved} resolvidas`)}</p>
            <span className="queue-meter" aria-hidden="true"><i style={{ width: `${conversations.length ? resolved / conversations.length * 100 : 0}%` }} /></span>
          </div>
        </div>}
        <a className="sidebar-link" href="https://github.com/oliverzxr/context-ai" target="_blank" rel="noreferrer" aria-label={t("Project guide on GitHub", "Guia do projeto no GitHub")}>
          <CircleHelp size={17} aria-hidden="true" /> <span>{t("Project guide", "Guia do projeto")}</span> <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      </div>
    </aside>
    <div className="app-main">
      <header className="topbar">
        <label className="workspace-search"><Search size={19} aria-hidden="true" />
          <input ref={searchInput} type="search" value={search} aria-label={t("Search conversations", "Buscar conversas")}
            placeholder={t("Search conversations…", "Buscar conversas…")} onChange={(event) => {
              setSearch(event.target.value);
              if (view !== "inbox") navigate("inbox", false);
            }} />
          <kbd aria-hidden="true">Ctrl K</kbd>
        </label>
        {mode && <span className={`mode-tag ${demo ? "demo" : "live"}`} title={demo ? t("Fictional data and local replies", "Dados fictícios e respostas locais") : t("Provider-backed generation", "Geração com provedor de IA")}>
          <Zap size={16} aria-hidden="true" />{demo ? t("Demo mode", "Modo demonstração") :
            workspace?.ai.disabled ? t("Private workspace", "Workspace privado") : mode === "byok" ? "Gemini BYOK" : "Gemini"}</span>}
      </header>
      <main className="main-content" id="main" tabIndex={-1}>
        <div className="page-heading"><h1 id="page-title" tabIndex={-1}>{t(viewInfo.heading[0], viewInfo.heading[1])}</h1>
          <p>{t(viewInfo.description[0], viewInfo.description[1])}</p></div>
        {error && <Notice type="error" text={error} dismiss={() => setError("")} />}
        {notice && <Notice type="success" text={notice} dismiss={() => setNotice("")} />}
        {workspace && !workspace.ai.unlocked && view !== "agent" && <div className="local-access-banner">
          <p>{t("This local workspace is locked.", "Este workspace local está bloqueado.")}</p>
          <button className="button secondary" type="button" onClick={() => navigate("agent")}>{t("Open Agent settings", "Abrir configurações do agente")}</button>
        </div>}
        {!workspace ? <><BootstrapState loading={booting} retry={() => void retry()} />
          {!booting && <Link href="/account" className="library-link">{t("Manage account", "Gerenciar conta")}</Link>}</> : <>
          {view === "inbox" && workspace.account && !workspace.account.onboardingHidden &&
            <section className="view-panel onboarding" aria-labelledby="onboarding-title">
              <div className="view-heading"><div><h2 id="onboarding-title">{t("Set up your workspace", "Configure seu workspace")}</h2>
                <p>{t("Choose any step. You can return here from Settings.", "Escolha uma etapa. Você pode retomar a configuração em Configurações.")}</p></div>
                <button className="button secondary" type="button" disabled={busy} onClick={() => void updateProfile({ onboardingHidden: true })}>
                  {t("Continue later", "Continuar depois")}</button></div>
              <div className="onboarding-links">
                <button className="button secondary" type="button" onClick={() => navigate("preferences")}><Settings2 size={16} aria-hidden="true" />{t("Name workspace", "Nomear workspace")}</button>
                <button className="button secondary" type="button" onClick={() => navigate("agent")}><Sparkles size={16} aria-hidden="true" />{t("Customize agent", "Personalizar agente")}</button>
                <button className="button secondary" type="button" onClick={() => navigate("agent")}><Zap size={16} aria-hidden="true" />
                  {workspace.ai.keyConfigured ? t("Gemini connected", "Gemini conectado") : t("Connect Gemini", "Conectar Gemini")}</button>
                <button className="button secondary" type="button" onClick={() => navigate("knowledge")}><BookOpen size={16} aria-hidden="true" />{t("Import documents", "Importar documentos")}</button>
                <button className="button secondary" type="button" onClick={() => navigate("playground")}><FlaskConical size={16} aria-hidden="true" />{t("Test in Playground", "Testar no Playground")}</button>
              </div>
            </section>}
          {view === "inbox" && <Inbox conversations={workspace.conversations} thread={workspace.thread} settings={workspace.settings} demo={demo} search={search}
            busy={busy} pending={pending} select={select} create={create} send={send} status={updateStatus} archive={archiveConversation} openLibrary={() => navigate("knowledge")} />}
          {view === "knowledge" && <Library documents={workspace.documents} upload={upload} remove={remove} busy={busy} reindex={reindex}
            generative={!demo} canImport={demo || workspace.ai.keyConfigured} openAgent={() => navigate("agent")} />}
          {view === "insights" && <Dashboard metrics={metrics} loading={metricsLoading} retry={() => void refreshMetrics()} />}
          {view === "agent" && <AgentSettings key={JSON.stringify(workspace.settings)} initial={workspace.settings} mode={workspace.mode}
            busy={busy} save={save} connection={workspace.ai} updateConnection={updateConnection} />}
          {view === "playground" && <Playground mode={workspace.mode} settings={workspace.settings} connection={workspace.ai} openAgent={() => navigate("agent")} />}
          {view === "integrations" && <Integrations />}
          {view === "preferences" && <>
            {workspace.account && <div className="preferences-layout onboarding">
            <section className="view-panel" aria-labelledby="private-profile">
              <div className="view-heading"><div><h2 id="private-profile">Workspace</h2>
                <p>{t("Set a name and a visual identifier for your inbox.", "Escolha o nome e o identificador visual do Inbox.")}</p></div></div>
              <form className="ai-form workspace-profile-form" key={workspace.account.workspaceName + workspaceMark} onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                const name = data.get("workspaceName");
                const mark = data.get("workspaceMark");
                if (typeof name === "string" && name.trim() && (mark === "layers" || mark === "initials" || mark === "message")) {
                  void updateProfile({ workspaceName: name.trim(), workspaceMark: mark });
                }
              }}>
                <label>{t("Workspace name", "Nome do workspace")}<input name="workspaceName" defaultValue={workspaceName} required maxLength={48} /></label>
                <label>{t("Workspace mark", "Identidade do workspace")}<select name="workspaceMark" defaultValue={workspaceMark}>
                  <option value="layers">{t("Layers", "Camadas")}</option><option value="message">{t("Chat", "Conversa")}</option>
                  <option value="initials">{t("Initials", "Iniciais")}</option>
                </select></label>
                <div className="ai-actions"><button className="button primary" disabled={busy}>{t("Save workspace", "Salvar workspace")}</button>
                  {workspace.account.onboardingHidden && <button className="button secondary" type="button" disabled={busy} onClick={async () => {
                    if (await updateProfile({ onboardingHidden: false })) navigate("inbox", false);
                  }}>{t("Resume setup", "Retomar configuração")}</button>}</div>
              </form>
            </section>
            <section className="view-panel" aria-labelledby="account-options">
              <div className="view-heading"><div><h2 id="account-options">{t("My account", "Minha conta")}</h2><p>{workspace.account.email}</p></div></div>
              <div className="provider-note"><h3>{t("Security and privacy", "Segurança e privacidade")}</h3>
                <p>{t("Manage your password, session and account deletion.", "Gerencie sua senha, sessão e exclusão da conta.")}</p>
                <Link href="/account" className="button secondary">{t("Manage account", "Gerenciar conta")}</Link></div>
            </section>
            </div>}
            <PreferencesView />
            <div className="settings-link-row"><button className="button secondary" type="button" onClick={() => navigate("integrations")}>
              <Plug size={16} aria-hidden="true" />{t("Open integrations", "Abrir integrações")}</button></div>
          </>}
        </>}
        {view !== "inbox" && <footer className="app-footer">{demo ?
          t("Demo workspace with fictional customers and example documents.", "Workspace demonstrativo com clientes fictícios e documentos de exemplo.") :
          workspace?.account ? t("Private workspace", "Workspace privado") :
            mode ? t("Workspace access is tied to this browser session.", "O acesso ao workspace está vinculado à sessão do navegador.") : "ContextAI"}</footer>}
      </main>
    </div>
  </div>;
}
