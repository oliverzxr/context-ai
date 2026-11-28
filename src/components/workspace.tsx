"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, BarChart3, BookOpen, ChevronDown, ChevronRight, CircleHelp, Inbox as InboxIcon, Layers2, PanelLeftClose, PanelLeftOpen, Settings2 } from "lucide-react";
import type { Conversation, DocumentRecord, Metrics, Settings, Status, Thread, Workspace } from "@/lib/contracts";
import { api, loadWorkspace, streamMessage } from "@/lib/client";
import { Inbox } from "./inbox";
import { Brand, Notice } from "./ui";
import { useThemeEnvironment } from "./theme";
import { AgentSettings, BootstrapState, Dashboard, Library } from "./views";

const navigation = {
  inbox: { title: "Inbox", heading: "Inbox", icon: InboxIcon, description: "Review conversations and the sources behind agent replies." },
  knowledge: { title: "Knowledge", heading: "Knowledge base", icon: BookOpen, description: "Manage the documents your agent can cite in a reply." },
  insights: { title: "Insights", heading: "Insights", icon: BarChart3, description: "Track support activity and how often the agent finds evidence." },
  agent: { title: "Agent settings", heading: "Agent settings", icon: Settings2, description: "Configure the support agent and your workspace appearance." },
};
type View = keyof typeof navigation;

export function WorkspaceApp() {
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

  useEffect(() => {
    let active = true;
    loadWorkspace().then(
      (data) => { if (active) { setWorkspace(data); setBooting(false); } },
      (failure: Error) => { if (active) { setError(failure.message); setBooting(false); } },
    );
    return () => { active = false; };
  }, []);

  function describeError(failure: unknown) {
    setError(failure instanceof Error ? failure.message : "Something went wrong. Please try again.");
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
    const { id, title, visitor, status, preview, updatedAt } = thread;
    const item: Conversation = { id, title, visitor, status, preview, updatedAt };
    setWorkspace((current) => current && ({
      ...current, thread, conversations: [item, ...current.conversations.filter((conversation) => conversation.id !== id)]
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    }));
  }

  async function refreshMetrics() {
    setMetricsLoading(true);
    setError("");
    try { setMetrics(await api<Metrics>("metrics")); }
    catch (failure) { describeError(failure); }
    finally { setMetricsLoading(false); }
  }

  function navigate(next: View) {
    setView(next);
    setNotice("");
    setError("");
    if (next === "insights") void refreshMetrics();
    requestAnimationFrame(() => document.getElementById("page-title")?.focus({ preventScroll: true }));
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
      setNotice(status === "waiting" ? "Conversation added to the human queue." :
        status === "resolved" ? "Conversation marked resolved." : "Conversation returned to the agent.");
    });
  }

  function upload(file: File) {
    return run(async () => {
      const body = new FormData();
      body.set("file", file);
      const document = await api<DocumentRecord>("documents", "POST", body);
      setWorkspace((current) => current && ({ ...current, documents: [document, ...current.documents] }));
      setNotice(`Indexed ${document.name}.`);
    });
  }

  function remove(id: string) {
    void run(async () => {
      await api(`documents/${id}`, "DELETE");
      setWorkspace((current) => current && ({ ...current, documents: current.documents.filter((item) => item.id !== id) }));
      setNotice("Document removed from retrieval.");
    });
  }

  function save(settings: Settings) {
    return run(async () => {
      const saved = await api<Settings>("settings", "PUT", settings);
      setWorkspace((current) => current && ({ ...current, settings: saved }));
      setNotice("Agent settings saved.");
    });
  }

  const mode = workspace?.mode;
  const demo = mode === "demo";
  const viewInfo = navigation[view];
  const waiting = workspace?.conversations.filter((item) => item.status === "waiting").length ?? 0;
  const workspaceName = demo ? "Fieldwork Supply" : "Support workspace";
  return <div className="app-shell" data-view={view} data-rail={railCollapsed ? "compact" : "full"}>
    <a className="skip-link" href="#main">Skip to content</a>
    <aside className="sidebar">
      <div className="brand-row">
        <div className="brand" aria-label="ContextAI"><Brand /><span>Context<span>AI</span></span></div>
        <button className="icon-button rail-toggle" type="button" aria-controls="workspace-nav" aria-expanded={!railCollapsed}
          aria-label={railCollapsed ? "Expand sidebar" : "Collapse sidebar"} title={railCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          onClick={() => setRailCollapsed((collapsed) => !collapsed)}>
          {railCollapsed ? <PanelLeftOpen size={16} aria-hidden="true" /> : <PanelLeftClose size={16} aria-hidden="true" />}
        </button>
      </div>
      {mode && <details className="workspace-switch">
        <summary className="workspace-label" title={workspaceName}>
          <span className="workspace-mark"><Layers2 size={16} aria-hidden="true" /></span>
          <span className="workspace-identity"><strong>{workspaceName}</strong><small>{demo ? "Sample workspace" : "Browser workspace"}</small></span>
          <ChevronDown className="workspace-chevron" size={14} aria-hidden="true" />
        </summary>
        <div className="workspace-details">
          <strong>{workspaceName}</strong>
          <p>{demo ? "Fictional customers and example documents for exploring ContextAI." : "Documents and conversations are tied to this browser session."}</p>
        </div>
      </details>}
      <p className="nav-heading">Workspace</p>
      <nav className="nav" id="workspace-nav" aria-label="Workspace">
        {(Object.keys(navigation) as View[]).map((key) => {
          const { icon: Icon, title } = navigation[key];
          return <button type="button" key={key} className={view === key ? "selected" : ""} aria-current={view === key ? "page" : undefined}
            title={title}
            onClick={() => navigate(key)} disabled={busy || !workspace}><Icon size={18} aria-hidden="true" /><span className="nav-label">{title}</span>
            {key === "inbox" && waiting > 0 && <span className="nav-count" title={`${waiting} need human review`}>{waiting}</span>}
          </button>;
        })}
      </nav>
      <a className="sidebar-link" href="https://github.com/oliverzxr/context-ai" target="_blank" rel="noreferrer" aria-label="Project guide on GitHub">
        <CircleHelp size={17} aria-hidden="true" /> <span>Project guide</span> <ArrowUpRight size={14} aria-hidden="true" />
      </a>
    </aside>
    <div className="app-main">
      <header className="topbar">
        <div className="breadcrumbs"><span>{demo ? "Fieldwork Supply" : "Workspace"}</span><ChevronRight size={13} aria-hidden="true" /><strong>{viewInfo.title}</strong></div>
        {mode && <span className={`mode-tag ${demo ? "demo" : "live"}`} title={demo ? "Example data and local extractive replies" : "Provider-backed generation"}>
          <span aria-hidden="true" />{demo ? "Demo mode" : mode === "gemini" ? "Gemini API" : "AI Gateway"}</span>}
      </header>
      <main className="main-content" id="main" tabIndex={-1}>
        <div className="page-heading"><h1 id="page-title" tabIndex={-1}>{viewInfo.heading}</h1><p>{viewInfo.description}</p></div>
        {error && <Notice type="error" text={error} dismiss={() => setError("")} />}
        {notice && <Notice type="success" text={notice} dismiss={() => setNotice("")} />}
        {!workspace ? <BootstrapState loading={booting} retry={() => void retry()} /> : <>
          {view === "inbox" && <Inbox conversations={workspace.conversations} thread={workspace.thread} settings={workspace.settings} demo={demo}
            busy={busy} pending={pending} select={select} create={create} send={send} status={updateStatus} openLibrary={() => navigate("knowledge")} />}
          {view === "knowledge" && <Library documents={workspace.documents} upload={upload} remove={remove} busy={busy} />}
          {view === "insights" && <Dashboard metrics={metrics} loading={metricsLoading} retry={() => void refreshMetrics()} />}
          {view === "agent" && <AgentSettings key={JSON.stringify(workspace.settings)} initial={workspace.settings} demo={demo} busy={busy} save={save} />}
        </>}
        <footer className="app-footer">{demo ? "Demo workspace with fictional customers and example documents." :
          mode ? "Workspace access is tied to this browser session." : "ContextAI"}</footer>
      </main>
    </div>
  </div>;
}
