"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, BarChart3, BookOpen, ChevronDown, CircleHelp, FlaskConical, Layers2, LogOut, MessageSquareMore, PanelLeftClose, PanelLeftOpen, Plug, Search, Settings2, Sparkles, Zap } from "lucide-react";
import { useRouter } from "next/navigation";
import { workspaceView, type AiConnection, type Conversation, type DocumentRecord, type Metrics, type Settings, type Status, type Thread, type Workspace, type WorkspaceAccount, type WorkspaceView } from "@/lib/contracts";
import { api, loadWorkspace, streamMessage, WorkspaceError, workspaceError } from "@/lib/client";
import { Inbox } from "./inbox";
import { Brand, initials, Notice } from "./ui";
import { useThemeEnvironment } from "./theme";
import { PreferencesView, usePreferences } from "./preferences";
import { Playground } from "./ai";
import { LanguageProvider, useLanguage } from "./language";
import { AgentSettings, BootstrapState, Dashboard, Library } from "./views";
import { Integrations } from "./integrations";
import { AccountSettings } from "./account-settings";
import { Onboarding } from "./onboarding";
import { accountChanges, authRequest, useAuthErrors } from "./auth-form";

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
    description: ["Manage your workspace, profile, security and support preferences.", "Gerencie seu workspace, perfil, segurança e preferências de atendimento."] },
} as const;
type View = WorkspaceView;

function cacheThread(cache: Map<string, Thread>, thread: Thread) {
  cache.delete(thread.id);
  cache.set(thread.id, thread);
  if (cache.size > 12) cache.delete(cache.keys().next().value!);
}

function invalidatedSession(failure: unknown) {
  return failure instanceof WorkspaceError && ["account_required", "workspace_changed", "accounts_disabled", "account_deleting"].includes(failure.code);
}

export function WorkspaceApp({ privateAccount = false, initialView = "inbox" }: { privateAccount?: boolean; initialView?: View } = {}) {
  return <LanguageProvider><WorkspaceContent privateAccount={privateAccount} initialView={initialView} /></LanguageProvider>;
}

function WorkspaceContent({ privateAccount, initialView }: { privateAccount: boolean; initialView: View }) {
  const { t, locale } = useLanguage();
  const router = useRouter();
  const explainAuth = useAuthErrors();
  const preferences = usePreferences();
  useThemeEnvironment();
  const [view, setView] = useState<View>(initialView);
  const [initialAgentTab, setInitialAgentTab] = useState<"identity" | "provider">("identity");
  const [onboardingClosing, setOnboardingClosing] = useState(false);
  const profileMenu = useRef<HTMLDetailsElement>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const threadCache = useRef(new Map<string, Thread>());
  const selectingRequest = useRef(0);
  const operatorRetry = useRef<{ threadId: string; content: string; requestId: string } | null>(null);
  const [selecting, setSelecting] = useState(false);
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
  const headingFocus = useRef(0);

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        cancelAnimationFrame(headingFocus.current);
        searchInput.current?.focus();
      }
    }
    window.addEventListener("keydown", focusSearch);
    return () => {
      cancelAnimationFrame(headingFocus.current);
      window.removeEventListener("keydown", focusSearch);
    };
  }, []);

  useEffect(() => {
    let active = true;
    loadWorkspace().then(
      (data) => { if (active) { setWorkspace(data); setBooting(false); } },
      (failure: Error) => { if (active) { setError(workspaceError(failure, document.documentElement.lang)); setBooting(false); } },
    );
    return () => { active = false; };
  }, []);

  useEffect(() => {
    function restoreView() {
      const query = new URLSearchParams(window.location.search);
      setInitialAgentTab("identity");
      setView(workspaceView(query.get("view"), query.get("section") === "account"));
    }
    window.addEventListener("popstate", restoreView);
    return () => window.removeEventListener("popstate", restoreView);
  }, []);

  useEffect(() => {
    if (!privateAccount || typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(accountChanges);
    channel.onmessage = ({ data }) => {
      if (data !== "changed") return;
      setWorkspace(null);
      window.location.reload();
    };
    return () => channel.close();
  }, [privateAccount]);

  const sessionLost = useEffectEvent((failure: unknown) => {
    if (invalidatedSession(failure)) describeError(failure);
  });

  const canPollWeb = workspace?.webSync && view === "inbox" && !busy && !selecting;
  const selectedWebThread = workspace?.thread?.visitor === "Web visitor" ? workspace.thread.id : undefined;
  const webVersion = useEffectEvent((id: string) => workspace?.thread?.id === id ? workspace.thread.updatedAt : "");
  useEffect(() => {
    if (!canPollWeb) return;
    let active = true;
    let running = false;
    let refreshOnReturn = false;
    async function refreshWeb() {
      if (!active || document.hidden || running) return;
      running = true;
      try {
        const query = selectedWebThread ? `?thread=${encodeURIComponent(selectedWebThread)}&since=${encodeURIComponent(webVersion(selectedWebThread))}` : "";
        const { conversations, thread } = await api<{ conversations: Conversation[]; thread: Thread | null }>("inbox/sync" + query);
        if (active) {
          const versions = new Map(conversations.map(({ id, updatedAt }) => [id, updatedAt]));
          for (const [id, cached] of threadCache.current) {
            if (versions.get(id) !== cached.updatedAt) threadCache.current.delete(id);
          }
          if (thread) cacheThread(threadCache.current, thread);
          setWorkspace((current) => {
            if (!current) return current;
            const next = thread?.id === current.thread?.id && thread ? thread : current.thread;
            if (next === current.thread && JSON.stringify(conversations) === JSON.stringify(current.conversations)) return current;
            return { ...current, conversations, thread: next };
          });
        }
      } catch (failure) { if (active) sessionLost(failure); }
      finally {
        running = false;
        if (refreshOnReturn) {
          refreshOnReturn = false;
          void refreshWeb();
        }
      }
    }
    function resumeWeb() {
      if (document.hidden) return;
      if (running) refreshOnReturn = true;
      else void refreshWeb();
    }
    void refreshWeb();
    const interval = window.setInterval(() => void refreshWeb(), selectedWebThread ? 2_500 : 4_000);
    window.addEventListener("focus", resumeWeb);
    document.addEventListener("visibilitychange", resumeWeb);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", resumeWeb);
      document.removeEventListener("visibilitychange", resumeWeb);
    };
  }, [canPollWeb, selectedWebThread]);

  function describeError(failure: unknown) {
    if (invalidatedSession(failure)) {
      threadCache.current.clear();
      setWorkspace(null);
    }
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

  function showThread(thread: Thread) {
    const { id, title, visitor, status, preview, updatedAt, archivedAt } = thread;
    const item: Conversation = { id, title, visitor, status, preview, updatedAt, archivedAt };
    setWorkspace((current) => current && ({
      ...current, thread, conversations: [item, ...current.conversations.filter((conversation) => conversation.id !== id)]
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    }));
  }

  function recordThread(thread: Thread) {
    cacheThread(threadCache.current, thread);
    showThread(thread);
  }

  async function refreshMetrics() {
    setMetricsLoading(true);
    setError("");
    try { setMetrics(await api<Metrics>(`metrics?timeZone=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")}`)); }
    catch (failure) { describeError(failure); }
    finally { setMetricsLoading(false); }
  }

  const loadMetrics = useEffectEvent(refreshMetrics);
  const workspaceReady = !!workspace;
  useEffect(() => {
    if (view !== "insights" || !workspaceReady) return;
    const frame = requestAnimationFrame(() => void loadMetrics());
    return () => cancelAnimationFrame(frame);
  }, [view, workspaceReady]);

  function navigate(next: View, focus = true) {
    if (next === "agent") setInitialAgentTab("identity");
    setView(next);
    setNotice("");
    setError("");
    if (next !== view) {
      const url = new URL(window.location.href);
      url.searchParams.delete("section");
      if (next === "inbox") url.searchParams.delete("view");
      else url.searchParams.set("view", next);
      window.history.pushState(null, "", url);
    }
    cancelAnimationFrame(headingFocus.current);
    if (focus) headingFocus.current = requestAnimationFrame(() => document.getElementById("page-title")?.focus({ preventScroll: true }));
  }

  function openProvider() {
    navigate("agent");
    setInitialAgentTab("provider");
  }

  async function select(id: string) {
    if (busy) return false;
    const attempt = ++selectingRequest.current;
    const active = workspace?.thread;
    if (active && active.updatedAt === workspace?.conversations.find(({ id }) => id === active.id)?.updatedAt) {
      cacheThread(threadCache.current, active);
    }
    const copy = threadCache.current.get(id);
    const item = workspace?.conversations.find((conversation) => conversation.id === id);
    if (copy) {
      setWorkspace((current) => current && { ...current, thread: copy });
      if (copy.updatedAt === item?.updatedAt) { setSelecting(false); return true; }
    }
    setSelecting(true);
    setError("");
    try {
      const loaded = await api<Thread>(`conversations/${id}`);
      if (attempt !== selectingRequest.current) return false;
      recordThread(loaded);
      return true;
    } catch (failure) {
      if (attempt === selectingRequest.current) describeError(failure);
      return false;
    } finally { if (attempt === selectingRequest.current) setSelecting(false); }
  }

  function create() {
    return run(async () => { recordThread(await api<Thread>("conversations", "POST")); });
  }

  async function send(content: string, operator: boolean) {
    const thread = workspace?.thread;
    if (!thread) return false;
    return run(async () => {
      if (operator) {
        const previous = operatorRetry.current;
        const requestId = previous?.threadId === thread.id && previous.content === content ? previous.requestId : crypto.randomUUID();
        operatorRetry.current = { threadId: thread.id, content, requestId };
        showThread({ ...thread, status: "handling", preview: content, messages: [...thread.messages, {
          id: requestId, role: "operator", content, citations: [], outcome: null, createdAt: "",
          operatorName: workspace?.account?.displayName,
        }] });
        try {
          recordThread(await api<Thread>(`conversations/${thread.id}/operator-reply`, "POST", { content, requestId }));
          operatorRetry.current = null;
        } catch (failure) { showThread(thread); throw failure; }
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
    const active = workspace?.thread;
    if (!active) return;
    const { id } = active;
    void run(async () => {
      showThread({ ...active, status });
      try { recordThread(await api<Thread>(`conversations/${id}/status`, "PATCH", { status })); }
      catch (failure) { showThread(active); throw failure; }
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
      setWorkspace((current) => current && ({ ...current, settings: saved, account: current.account && {
        ...current.account, onboardingSteps: Array.from(new Set([...current.account.onboardingSteps, "agent" as const])),
      } }));
      setNotice(t("Agent settings saved.", "Configurações do agente salvas."));
    });
  }

  function updateProfile(patch: Partial<Omit<WorkspaceAccount, "email">>) {
    return run(async () => {
      const saved = await api<Omit<WorkspaceAccount, "email">>("profile", "PATCH", patch);
      setWorkspace((current) => current?.account ? { ...current, account: { ...current.account, ...saved } } : current);
      if (patch.workspaceName) setNotice(t("Workspace saved.", "Workspace salvo."));
    });
  }
  async function hideOnboarding() {
    if (onboardingClosing) return;
    setOnboardingClosing(true);
    try {
      if (await updateProfile({ onboardingHidden: true })) requestAnimationFrame(() => document.getElementById("page-title")?.focus());
    } finally { setOnboardingClosing(false); }
  }
  async function sidebarLogout() {
    if (busy) return;
    setBusy(true);
    try {
      await authRequest({ action: "logout" });
      router.replace("/");
      router.refresh();
    } catch (failure) { setError(explainAuth(failure)); }
    finally { setBusy(false); }
  }

  const mode = workspace?.mode;
  const demo = mode === "demo";
  const viewInfo = navigation[view];
  const conversations = workspace?.conversations ?? [];
  const activeCount = conversations.filter(({ archivedAt }) => !archivedAt).length;
  const waiting = conversations.filter((item) => item.status === "waiting").length;
  const resolved = conversations.filter((item) => item.status === "resolved").length;
  const accountName = workspace?.account?.workspaceName;
  const workspaceMark = workspace?.account ? "initials" : "layers";
  const workspaceName = accountName === "My workspace" ? t("My workspace", "Meu workspace") :
    accountName ?? (demo ? "Fieldwork Supply" : t("Support workspace", "Workspace de atendimento"));
  if (!workspace && privateAccount) return <main className="workspace-bootstrap">
    <div className="brand"><Brand /><span>ContextAI</span></div>
    <BootstrapState loading={booting} retry={() => void retry()} />
    {error && <p className="import-error" role="alert">{error}</p>}
    {!booting && (initialView === "preferences" ? <AccountSettings /> :
      <Link href="/account" className="library-link">{t("Manage account", "Gerenciar conta")}</Link>)}
    {!booting && <Link href="/" className="library-link">{t("Back to sign in", "Voltar para o login")}</Link>}
  </main>;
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
            {workspaceMark === "initials" ? initials(workspaceName) : <Layers2 size={16} />}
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
        {workspace?.account && <details className="sidebar-profile" ref={profileMenu} onKeyDown={(event) => {
          if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); }
        }}>
          <summary aria-label={t("Profile menu", "Menu do perfil")} title={workspace.account.displayName || t("My account", "Minha conta")}>
            <span className="workspace-mark" data-mark="initials" aria-hidden="true">{initials(workspace.account.displayName || t("My account", "Minha conta"))}</span>
            <strong>{workspace.account.displayName || t("My account", "Minha conta")}</strong><ChevronDown size={14} aria-hidden="true" />
          </summary>
          <div className="sidebar-profile-actions">
            <button className="button secondary" type="button" onClick={() => {
              if (profileMenu.current) profileMenu.current.open = false;
              navigate("preferences");
            }}>{t("Manage profile", "Gerenciar perfil")}</button>
            <button className="button secondary" type="button" disabled={busy} onClick={() => void sidebarLogout()}>
              <LogOut size={15} aria-hidden="true" />{t("Sign out", "Sair")}</button>
          </div>
        </details>}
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
            workspace?.ai.disabled ? t("Private workspace", "Workspace privado") : mode === "byok" ?
              (workspace?.ai.keyConfigured ? t("Gemini connected", "Gemini conectado") : t("Gemini · setup required", "Gemini · falta configurar")) : "Gemini"}</span>}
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
            <Onboarding workspace={workspace} busy={busy} closing={onboardingClosing} navigate={(next, provider) => provider ? openProvider() : navigate(next)}
              hide={() => void hideOnboarding()} />}
          {view === "inbox" && <Inbox conversations={workspace.conversations} thread={workspace.thread} settings={workspace.settings} demo={demo} search={search}
            busy={busy} selecting={selecting} pending={pending} select={select} create={create} send={send} status={updateStatus} archive={archiveConversation} openLibrary={() => navigate("knowledge")} />}
          {view === "knowledge" && <Library documents={workspace.documents} upload={upload} remove={remove} busy={busy} reindex={reindex}
            generative={!demo} canImport={demo || workspace.ai.keyConfigured} providerDisabled={workspace.ai.disabled} openAgent={openProvider} />}
          {view === "insights" && <Dashboard metrics={metrics} loading={metricsLoading} retry={() => void refreshMetrics()} />}
          {view === "agent" && <AgentSettings initial={workspace.settings} mode={workspace.mode} initialTab={initialAgentTab}
            busy={busy} save={save} connection={workspace.ai} updateConnection={updateConnection} workspaceName={workspaceName} />}
          {view === "playground" && <Playground mode={workspace.mode} settings={workspace.settings} connection={workspace.ai} openAgent={openProvider} workspaceName={workspaceName}
            onRun={() => setWorkspace((current) => current?.account ? { ...current, account: {
              ...current.account, onboardingSteps: Array.from(new Set([...current.account.onboardingSteps, "playground" as const])),
            } } : current)} />}
          {view === "integrations" && <Integrations privatePreview={workspace.webPreview} />}
          {view === "preferences" && <>
            {workspace.account ? <div className="preferences-layout private-settings">
            <div className="settings-column">
            <section className="view-panel" aria-labelledby="private-profile">
              <div className="view-heading"><div><h2 id="private-profile">Workspace</h2>
                  <p>{t("Your workspace name sets its initials and the agent’s default company.", "O nome define as iniciais do workspace e a empresa padrão do agente.")}</p></div></div>
              <form className="ai-form workspace-profile-form" key={workspace.account.workspaceName + workspaceMark} onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                const name = data.get("workspaceName");
                if (typeof name === "string" && name.trim()) {
                  void updateProfile({ workspaceName: name.trim(), workspaceMark: "initials" });
                }
              }}>
                <label>{t("Workspace name", "Nome do workspace")}<input name="workspaceName" defaultValue={workspaceName} required maxLength={48} /></label>
                <div className="ai-actions"><button className="button primary" disabled={busy}>{t("Save workspace", "Salvar workspace")}</button>
                  {workspace.account.onboardingHidden && <button className="button secondary" type="button" disabled={busy} onClick={async () => {
                    if (await updateProfile({ onboardingHidden: false })) navigate("inbox", false);
                  }}>{t("Resume setup", "Retomar configuração")}</button>}</div>
              </form>
            </section>
            <PreferencesView section="appearance" />
            </div>
            <div className="settings-column">
            <AccountSettings onSave={(displayName) => setWorkspace((current) => current?.account ? {
              ...current, account: { ...current.account, displayName },
            } : current)} />
            <PreferencesView section="support" />
            </div>
            </div> : <PreferencesView />}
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
