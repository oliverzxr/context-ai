import { createHash, randomBytes, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supportStatuses, type StreamEvent, type Workspace } from "@/lib/contracts";
import { answer } from "./answer";
import { config, LIMITS } from "./config";
import { database, type Database } from "./db";
import { AppError, publicError } from "./errors";
import { extract } from "./knowledge";
import { embeddings, retrieve } from "./retrieval";
import * as store from "./store";

const sessionCookie = "contextai_session";
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const sessionId = (token: string) => createHash("sha256").update(token).digest("hex");
const string = (max: number) => z.string().trim().min(1).max(max);
const messageSchema = z.object({ content: string(LIMITS.messageLength) }).strict();
const statusSchema = z.object({ status: z.enum(supportStatuses) }).strict();
const settingsSchema = z.object({ name: string(32), instructions: string(LIMITS.instructions), autoHandoff: z.boolean() }).strict();
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const loopbackHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::(\d{1,5}))?$/i;

export function forbidCrossOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  const { nextUrl } = request;
  const host = request.headers.get("host")?.match(loopbackHost);
  let expectedOrigin = nextUrl.origin;
  // Next.js can normalize a loopback URL to localhost internally.
  if (nextUrl.protocol === "http:" && loopbackHost.test(nextUrl.hostname) && host &&
      (host[2] ?? "80") === (nextUrl.port || "80")) {
    const port = nextUrl.port ? `:${nextUrl.port}` : "";
    expectedOrigin = `http://${host[1].toLowerCase()}${port}`;
  }
  if (fetchSite === "cross-site" || (origin && origin !== expectedOrigin)) {
    throw new AppError(403, "origin_forbidden", "This request must come from the ContextAI workspace.");
  }
}

async function boundedBody(request: NextRequest, limit: number) {
  const declared = Number(request.headers.get("content-length"));
  if (declared > limit) throw new AppError(413, "body_too_large", "The request is too large.");
  const reader = request.body?.getReader();
  if (!reader) throw new AppError(400, "missing_body", "A request body is required.");
  const parts: ArrayBuffer[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        throw new AppError(413, "body_too_large", "The request is too large.");
      }
      parts.push(Uint8Array.from(value).buffer);
    }
  } finally {
    reader.releaseLock();
  }
  return new Response(new Blob(parts), { headers: { "Content-Type": request.headers.get("content-type") ?? "" } });
}

async function readJson<T>(request: NextRequest, schema: z.ZodType<T>): Promise<T> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    throw new AppError(415, "unsupported_media_type", "Send a JSON body.");
  }
  const body = await boundedBody(request, 10_000);
  const result = schema.safeParse(await body.json().catch(() => null));
  if (!result.success) throw new AppError(400, "invalid_input", result.error.issues[0]?.message ?? "Invalid input.");
  return result.data;
}

async function session(db: Database, request: NextRequest) {
  const token = request.cookies.get(sessionCookie)?.value;
  if (!token || !tokenPattern.test(token)) return null;
  const id = sessionId(token);
  const [row] = await db.query<{ id: string }>(`
    SELECT id FROM contextai.workspaces WHERE id = $1
      AND (NOT $2::boolean OR created_at >= now() - interval '7 days')`, [id, config().PUBLIC_DEMO === "true"]);
  return row?.id ?? null;
}

async function workspaceResponse(db: Database, request: NextRequest, workspace: string | null) {
  let token: string | undefined;
  if (!workspace) {
    forbidCrossOrigin(request);
    token = randomBytes(32).toString("base64url");
    workspace = sessionId(token);
    await store.newWorkspace(db, workspace);
  }
  const [conversations, settings, documents] = await Promise.all([
    store.conversations(db.query, workspace), store.settings(db.query, workspace), store.documents(db.query, workspace),
  ]);
  const thread = conversations[0] ? await store.thread(db.query, workspace, conversations[0].id) : null;
  const result: Workspace = { mode: config().AI_MODE, conversations, settings, documents, thread };
  const response = json(result);
  if (token) response.cookies.set(sessionCookie, token, {
    httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:" || process.env.VERCEL === "1",
    path: "/", maxAge: config().PUBLIC_DEMO === "true" ? 604_800 : 2_592_000,
  });
  return response;
}

async function streamReply(db: Database, workspace: string, id: string, request: NextRequest) {
  const { content } = await readJson(request, messageSchema);
  await store.chargeMutation(db, workspace, "chat");
  const lease = randomUUID();
  const { status, count } = await store.reserveTurn(db, workspace, id, lease);
  const controller = new AbortController();
  const signal = AbortSignal.any([request.signal, controller.signal]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(sink) {
      const send = (event: StreamEvent) => {
        if (!signal.aborted) sink.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      try {
        const [current, settings] = await Promise.all([
          store.thread(db.query, workspace, id), store.settings(db.query, workspace),
        ]);
        const preceding = current.messages.findLast((message) => message.role === "visitor");
        const followUp = /^(and |what about |how about |what if |e se )/i.test(content) && preceding;
        const search = followUp && config().AI_MODE !== "demo" ? `${preceding.content}\n${content}` : content;
        const evidence = status === "open" ? await retrieve(db.query, workspace, search, signal) : [];
        const reply = status === "open" ? await answer(content, evidence, settings, current.messages,
          (text) => send({ type: "delta", text }), signal) : null;
        signal.throwIfAborted();
        const nextStatus = reply?.outcome === "insufficient" && settings.autoHandoff ? "waiting" : status;
        const thread = await store.saveTurn(db, workspace, id, lease, content, count === 0, nextStatus, reply);
        send({ type: "done", thread });
      } catch (error) {
        if (!signal.aborted) {
          const failure = publicError(error);
          send({ type: "error", error: { code: failure.code, message: failure.message } });
        }
      } finally {
        await store.releaseTurn(db.query, workspace, id, lease).catch(() => {});
        if (!controller.signal.aborted) sink.close();
      }
    },
    cancel() { controller.abort(); },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform" },
  });
}

async function upload(db: Database, workspace: string, request: NextRequest) {
  await store.chargeMutation(db, workspace, "upload");
  const body = await boundedBody(request, LIMITS.uploadBytes + 8192);
  const form = await body.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw new AppError(400, "missing_file", "Select a document to import.");
  const document = await extract(file);
  const existing = await db.query(`SELECT id FROM contextai.documents WHERE workspace = $1 AND digest = $2`,
    [workspace, document.digest]);
  if (existing.length) throw new AppError(409, "duplicate_file", "This document is already indexed.");
  await store.chargeDocumentEmbeddings(db.query, document.passages.length);
  const vectors = await embeddings(document.passages.map((passage) => passage.content), "document", request.signal);
  return json(await store.importDocument(db, workspace, document, vectors), 201);
}

async function dispatch(request: NextRequest, path: string[]) {
  if (request.method !== "GET") forbidCrossOrigin(request);
  const db = await database();
  const workspace = await session(db, request);
  const route = path.join("/");
  const method = request.method;
  if (route === "workspace" && method === "GET") return workspaceResponse(db, request, workspace);
  if (!workspace) throw new AppError(401, "session_required", "Open the workspace to start a session.");
  if (route === "metrics" && method === "GET") return json(await store.metrics(db.query, workspace));
  if (route === "conversations" && method === "GET") return json(await store.conversations(db.query, workspace));
  if (route === "conversations" && method === "POST") {
    await store.chargeMutation(db, workspace, "edit");
    return json(await store.createConversation(db, workspace), 201);
  }
  if (route === "settings" && method === "GET") return json(await store.settings(db.query, workspace));
  if (route === "settings" && method === "PUT") {
    const payload = await readJson(request, settingsSchema);
    await store.chargeMutation(db, workspace, "edit");
    return json(await store.saveSettings(db.query, workspace, payload));
  }
  if (route === "documents" && method === "GET") return json(await store.documents(db.query, workspace));
  if (route === "documents" && method === "POST") return upload(db, workspace, request);
  const [resource, id, action] = path;
  if (!z.uuid().safeParse(id).success || path.length > 3) {
    throw new AppError(404, "not_found", "This endpoint does not exist.");
  }
  if (resource === "documents" && !action && method === "GET") return json(await store.indexedDocument(db.query, workspace, id));
  if (resource === "documents" && !action && method === "DELETE") {
    await store.chargeMutation(db, workspace, "edit");
    await store.removeDocument(db.query, workspace, id);
    return new Response(null, { status: 204 });
  }
  if (resource === "conversations") {
    if (!action && method === "GET") return json(await store.thread(db.query, workspace, id));
    if (action === "reply" && method === "POST") return streamReply(db, workspace, id, request);
    if (action === "operator-reply" && method === "POST") {
      const { content } = await readJson(request, messageSchema);
      await store.chargeMutation(db, workspace, "edit");
      return json(await store.operatorReply(db, workspace, id, content));
    }
    if (action === "status" && method === "PATCH") {
      const { status } = await readJson(request, statusSchema);
      await store.chargeMutation(db, workspace, "edit");
      return json(await store.setStatus(db, workspace, id, status));
    }
  }
  throw new AppError(404, "not_found", "This endpoint does not exist.");
}

export async function handle(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  try {
    return await dispatch(request, (await context.params).path);
  } catch (error) {
    const { status, code, message, retryAfter } = publicError(error);
    const response = json({ error: { code, message } }, status);
    if (retryAfter) response.headers.set("Retry-After", String(retryAfter));
    return response;
  }
}
