import type { StreamEvent, Thread, Workspace } from "./contracts";

export class WorkspaceError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

const errorsPt: Record<string, string> = {
  account_byok_disabled: "O Gemini está indisponível neste workspace.",
  account_deleting: "A exclusão da conta está pendente. Vá às configurações da conta para tentar novamente.",
  account_required: "Entre com um e-mail verificado para usar o workspace privado.",
  archive_requires_resolved: "Resolva a conversa antes de arquivá-la.",
  body_too_large: "O conteúdo excede o tamanho permitido.",
  conversation_archived: "Restaure a conversa antes de alterar a situação.",
  conversation_busy: "Já há uma resposta em andamento. Tente novamente em instantes.",
  web_preview_origin: "Use uma origem localhost com o mesmo protocolo para a prévia privada.",
  workspace_ai_busy: "Já há uma operação de IA no workspace. Aguarde a conclusão e tente novamente.",
  workspace_changed: "O workspace ativo mudou. Recarregue para continuar.",
  conversation_resolved: "Reabra a conversa antes de responder.",
  credential_required: "Conecte o Gemini em configurações do agente.",
  credential_unreadable: "Não foi possível ler a chave salva. Substitua-a nas configurações do agente.",
  duplicate_file: "Este documento já está indexado.",
  inbox_full: "O workspace atingiu o limite de conversas.",
  invalid_input: "Revise os campos e tente novamente.",
  local_access_required: "Desbloqueie o workspace local antes de usar o Gemini.",
  not_found: "O recurso solicitado não foi encontrado.",
  provider_authentication: "O Gemini recusou a chave. Verifique a chave e o acesso ao projeto.",
  provider_model_unavailable: "Este modelo do Gemini está indisponível no projeto.",
  provider_rate_limited: "A cota do Gemini foi atingida. Aguarde e tente novamente.",
  provider_timeout: "O Gemini demorou demais para responder. Tente novamente.",
  provider_invalid_answer: "O Gemini retornou uma resposta inválida. Tente novamente.",
  provider_unavailable: "O Gemini está temporariamente indisponível.",
  rate_limited: "Você atingiu o limite de uso. Aguarde e tente novamente.",
  reindex_required: "Reindexe os documentos em Dados para usar o modelo de embeddings atual.",
};

export function workspaceError(failure: unknown, locale: string) {
  if (locale === "pt-BR") return (failure instanceof WorkspaceError && errorsPt[failure.code]) ||
    "Não foi possível concluir a ação. Verifique os dados e tente novamente.";
  return failure instanceof Error ? failure.message : "The workspace could not complete that request.";
}

let privateScope: string | undefined;
async function request(path: string, init?: RequestInit) {
  const prefix = window.location.pathname === "/app" ? "private/" : "";
  const headers = new Headers(init?.headers);
  if (prefix && privateScope && path !== "workspace") headers.set("X-ContextAI-Cache-Scope", privateScope);
  const response = await fetch(`/api/${prefix}${path}`, { cache: "no-store", ...init, headers });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: { code?: string; message?: string } } | null;
    throw new WorkspaceError(body?.error?.code ?? "", body?.error?.message ?? "The workspace could not complete that request.");
  }
  return response;
}

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  const response = await request(path, {
    method,
    headers: body && !isForm ? { "Content-Type": "application/json" } : undefined,
    body: isForm ? body : body ? JSON.stringify(body) : undefined,
  });
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

let bootstrap: Promise<Workspace> | undefined;
export function loadWorkspace() {
  if (window.location.pathname === "/app") return api<Workspace>("workspace").then((workspace) => {
    privateScope = workspace.scopeStamp;
    return workspace;
  });
  bootstrap ??= api<Workspace>("workspace").finally(() => { bootstrap = undefined; });
  return bootstrap;
}

export async function streamMessage(id: string, content: string, onDelta: (text: string) => void) {
  const response = await request(`conversations/${id}/reply`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      content, locale: document.documentElement.lang === "pt-BR" ? "pt-BR" : "en-US",
    }),
  });
  if (!response.body) throw new Error("The reply stream did not start.");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let result: Thread | undefined;
  function apply(line: string) {
    if (!line.trim()) return;
    const event = JSON.parse(line) as StreamEvent;
    if (event.type === "error") throw new WorkspaceError(event.error.code, event.error.message);
    if (event.type === "delta") onDelta(event.text);
    if (event.type === "done") result = event.thread;
  }
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) apply(line);
    }
    apply(buffer);
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (!result) throw new Error("The reply was interrupted. Check the conversation before trying again.");
  return result;
}
