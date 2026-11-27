"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, BarChart3, BookOpen, ChevronRight, CircleHelp, Inbox as InboxIcon, Layers2, Settings2, X } from "lucide-react";
import type { Conversation, DocumentRecord, Metrics, Settings, Status, Thread, Workspace } from "@/lib/contracts";
import { api, loadWorkspace, streamMessage } from "@/lib/client";
import { Inbox } from "./inbox";
import { Brand } from "./ui";
import { AgentSettings, BootstrapState, Dashboard, Library } from "./views";

const navigation = {
  inbox: { title: "Inbox", icon: InboxIcon, description: "Review replies, check their sources, and step in when needed." },
  knowledge: { title: "Knowledge", icon: BookOpen, description: "Manage the documents your agent uses to answer questions." },
  insights: { title: "Insights", icon: BarChart3, description: "Track queue health and how often the agent replies with evidence." },
  agent: { title: "Agent settings", icon: Settings2, description: "Configure the support agent for this workspace." },
};
type View = keyof typeof navigation;

export function WorkspaceApp() {
  const [view, setView] = useState<View>("inbox");
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [booting, setBooting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<{ content: string; draft: string } | null>(null);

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
  }

  function select(id: string) {
    if (id === workspace?.thread?.id) return;
    void run(async () => { recordThread(await api<Thread>(`conversations/${id}`)); });
  }

  function create() {
    void run(async () => { recordThread(await api<Thread>("conversations", "POST")); });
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
    void run(async () => {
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
    void run(async () => {
      const saved = await api<Settings>("settings", "PUT", settings);
      setWorkspace((current) => current && ({ ...current, settings: saved }));
      setNotice("Agent settings saved.");
    });
  }

  const mode = workspace?.mode;
  const demo = mode === "demo";
  const viewInfo = navigation[view];
  return <div className="app-shell">
    <a className="skip-link" href="#main">Skip to content</a>
    <aside className="sidebar">
      <div className="brand"><Brand /><span>Context<span>AI</span></span></div>
      <div className="workspace-label"><span className="workspace-mark"><Layers2 size={17} /></span>
        <span><strong>{demo ? "Fieldwork Supply" : "Support workspace"}</strong><small>{demo ? "Sample workspace" : "Your workspace"}</small></span></div>
      <nav className="nav" aria-label="Workspace">
        {(Object.keys(navigation) as View[]).map((key) => {
          const { icon: Icon, title } = navigation[key];
          return <button type="button" key={key} className={view === key ? "selected" : ""} aria-current={view === key ? "page" : undefined}
            onClick={() => navigate(key)} disabled={busy || !workspace}><Icon size={18} aria-hidden="true" /><span>{title}</span>
            {key === "inbox" && !!workspace?.conversations.filter((item) => item.status === "waiting").length &&
              <span className="nav-count">{workspace.conversations.filter((item) => item.status === "waiting").length}</span>}
          </button>;
        })}
      </nav>
      <a className="sidebar-link" href="https://github.com/oliverzxr/context-ai" target="_blank" rel="noreferrer" aria-label="Project guide on GitHub">
        <CircleHelp size={17} /> <span>Project guide</span> <ArrowUpRight size={14} />
      </a>
    </aside>
    <div className="app-main">
      <header className="topbar">
        <div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14} /><strong>{viewInfo.title}</strong></div>
        {mode && <span className={`mode-tag ${demo ? "demo" : "live"}`} title={demo ? "Example data and local extractive replies" : "Provider-backed generation"}>
          <span />{demo ? "Demo mode" : mode === "gemini" ? "Gemini API" : "AI Gateway"}</span>}
      </header>
      <main className="main-content" id="main">
        <div className="page-heading"><h1>{viewInfo.title}</h1><p>{viewInfo.description}</p></div>
        {error && <div className="notice error" role="alert"><span>{error}</span><button type="button" className="icon-button" aria-label="Dismiss error" onClick={() => setError("")}><X size={16} /></button></div>}
        {notice && <div className="notice success" role="status"><span>{notice}</span><button type="button" className="icon-button" aria-label="Dismiss notice" onClick={() => setNotice("")}><X size={16} /></button></div>}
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
