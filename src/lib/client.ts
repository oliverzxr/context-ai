import type { StreamEvent, Thread, Workspace } from "./contracts";

async function request(path: string, init?: RequestInit) {
  const prefix = window.location.pathname === "/app" ? "private/" : "";
  const response = await fetch(`/api/${prefix}${path}`, { cache: "no-store", ...init });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message ?? "The workspace could not complete that request.");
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
  bootstrap ??= api<Workspace>("workspace").finally(() => { bootstrap = undefined; });
  return bootstrap;
}

export async function streamMessage(id: string, content: string, onDelta: (text: string) => void) {
  const response = await request(`conversations/${id}/reply`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content }),
  });
  if (!response.body) throw new Error("The reply stream did not start.");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let result: Thread | undefined;
  function apply(line: string) {
    if (!line.trim()) return;
    const event = JSON.parse(line) as StreamEvent;
    if (event.type === "error") throw new Error(event.error.message);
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
