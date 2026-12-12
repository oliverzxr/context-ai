import { createHash, randomBytes, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { accountProfile, completeOnboardingStep, privateWorkspace, updateAccountProfile } from "./accounts";
import { accountAction, handleAccountAction, requireAuthConfig, verifiedAccount } from "./auth";
import { workspaceCookieName } from "./auth-cookies";
import { agentAvatars, detailLevels, fallbackModes, geminiModels, replyLanguages, suggestionLimit, suggestionMaxLength, supportStatuses, tones, validSuggestions, workspaceMarks, type Message, type PlaygroundRun, type Settings, type StreamEvent, type Workspace } from "@/lib/contracts";
import { answer } from "./answer";
import { contextualQuery, conversationalReply, extractiveQuery, hasSecret, manipulationSignal, replyLocale, unsafePassage } from "./conversation";
import { config, LIMITS, matchesAccountOrigin, pilotCountryAllowed } from "./config";
import { database, ensureAccountIsolation, scopedDatabase, type Database } from "./db";
import { AppError, publicError } from "./errors";
import { extract } from "./knowledge";
import { embeddings, retrieve } from "./retrieval";
import * as credentials from "./credentials";
import { configuredEmbeddingModel, demoRuntime, fixedByokEmbedding, googleRuntime, vectorSpace, type Runtime } from "./provider";
import * as store from "./store";
import * as webChannel from "./web-channel";
import { measure, timedResponse } from "./timing";

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const sessionId = (token: string) => createHash("sha256").update(token).digest("hex");
const scopeStamp = (workspace: string) => sessionId(`cache-scope:${workspace}`);
const string = (max: number) => z.string().trim().min(1).max(max);
const messageSchema = z.object({ content: string(LIMITS.messageLength).refine((text) => !hasSecret(text), "Remove the credential before sending."),
  locale: z.enum(["pt-BR", "en-US"]).optional() }).strict();
const widgetMessageSchema = messageSchema.extend({ requestId: z.uuid().optional() });
const statusSchema = z.object({ status: z.enum(supportStatuses) }).strict();
const safeText = (max: number) => z.string().trim().max(max).refine((text) => !unsafePassage(text));
const statusCopy = (max: number) => safeText(max).refine((text) =>
  !/\b(?:encaminhei|transferi|encaminhada|transferida|transferred|sent (?:you|your conversation)|handed (?:you|over))\b/i.test(text));
const safeUrl = z.string().max(350).refine((value) => {
  if (!value) return true;
  const url = URL.parse(value);
  return url?.protocol === "https:" && !url.username && !url.password && !hasSecret(value);
});
const settingsSchema = z.object({ name: string(32).refine((value) => !unsafePassage(value)),
  instructions: z.string().trim().max(LIMITS.instructions).refine((value) => !hasSecret(value)), autoHandoff: z.boolean(),
  tone: z.enum(tones).optional(), replyLanguage: z.enum(replyLanguages).optional(),
  profile: z.object({
    company: safeText(64).optional(), avatar: z.enum(agentAvatars).optional(), welcome: statusCopy(240).optional(),
    introduce: z.boolean().optional(), suggestions: z.array(safeText(suggestionMaxLength).min(1)).max(suggestionLimit).refine(validSuggestions).optional(),
    detail: z.enum(detailLevels).optional(), fallback: z.enum(fallbackModes).optional(),
    fallbackMessage: statusCopy(400).optional(), supportEmail: z.union([z.email().max(160), z.literal("")]).optional(),
    contactUrl: safeUrl.optional(),
  }).strict().optional(),
}).strict();
const credentialSchema = z.object({ key: string(256).optional(), model: z.enum(geminiModels) }).strict();
const trialSchema = messageSchema.extend({
  history: z.array(z.object({ role: z.enum(["visitor", "agent"]), content: string(LIMITS.messageLength),
    outcome: z.enum(["grounded", "insufficient", "offered", "social", "blocked"]).nullable().optional() }).strict()).max(4).optional(),
  settings: settingsSchema.optional(),
}).strict();
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const loopbackHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::(\d{1,5}))?$/i;
const webOrigin = z.string().max(255).refine(webChannel.exactWebOrigin);
const webSettingsSchema = z.object({ enabled: z.boolean(), origins: z.array(webOrigin).max(10),
  accent: z.enum(["blue", "slate"]) }).strict().refine(({ enabled, origins }) => !enabled || origins.length > 0);

export function forbidCrossOrigin(request: NextRequest, accountOrigin?: string) {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  const { nextUrl } = request;
  const host = request.headers.get("host")?.match(loopbackHost);
  let expectedOrigin = accountOrigin ?? nextUrl.origin;
  // Next.js can normalize a loopback URL to localhost internally.
  if (!accountOrigin && nextUrl.protocol === "http:" && loopbackHost.test(nextUrl.hostname) && host &&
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
  const token = request.cookies.get(workspaceCookieName())?.value;
  if (!token || !tokenPattern.test(token)) return null;
  const id = sessionId(token);
  const [row] = await db.query<{ id: string }>(`
    SELECT id FROM contextai.workspaces WHERE id = $1 AND owner_user_id IS NULL
      AND (NOT $2::boolean OR created_at >= now() - interval '7 days')`, [id, config().PUBLIC_DEMO === "true"]);
  return row?.id ?? null;
}

async function workspaceResponse(db: Database, request: NextRequest, workspace: string | null, accountByok?: boolean, email?: string, displayName?: string) {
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
  const latest = conversations.find(({ archivedAt }) => !archivedAt);
  const thread = latest ? await store.thread(db.query, workspace, latest.id) : null;
  const result: Workspace = { mode: accountByok === undefined ? config().AI_MODE : "byok", conversations, settings, documents, thread,
    ai: await credentials.connection(db.query, workspace, accountByok),
    webPreview: !!email && webChannel.privateWebPreview(),
    webSync: email ? webChannel.privateWebPreview() : webChannel.webDemoAllowed() && !webChannel.privateWebPreview(),
    scopeStamp: email ? scopeStamp(workspace) : undefined,
    account: email ? { email, displayName, ...await accountProfile(db.query, workspace) } : undefined };
  const response = json(result);
  if (token) response.cookies.set(workspaceCookieName(), token, {
    httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:" || process.env.VERCEL === "1",
    path: "/", maxAge: config().PUBLIC_DEMO === "true" ? 604_800 : 2_592_000,
  });
  return response;
}

async function withWorkspaceCompany(db: Database, workspace: string, settings: Settings, privateAccount: boolean) {
  if (!privateAccount || settings.profile?.company) return settings;
  const { workspaceName } = await accountProfile(db.query, workspace);
  return { ...settings, profile: { ...settings.profile, company: workspaceName === "My workspace" ? undefined : workspaceName } };
}

async function streamReply(db: Database, workspace: string, id: string, request: NextRequest, accountByok?: boolean) {
  const { content, locale } = await readJson(request, messageSchema);
  await store.chargeMutation(db, workspace, "chat", accountByok !== undefined);
  const lease = randomUUID();
  const { status, count } = await store.reserveTurn(db, workspace, id, lease);
  const controller = new AbortController();
  const signal = AbortSignal.any([request.signal, controller.signal]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(sink) {
      let committed = false;
      const send = (event: StreamEvent) => {
        if (!signal.aborted) sink.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      try {
        const thread = await commitVisitorTurn(db, workspace, id, lease, status, count, content,
          (text) => send({ type: "delta", text }), signal, { accountByok, locale });
        committed = true;
        send({ type: "done", thread });
      } catch (error) {
        if (!signal.aborted) {
          const failure = publicError(error);
          send({ type: "error", error: { code: failure.code, message: failure.message } });
        }
      } finally {
        if (!committed) await store.releaseTurn(db.query, workspace, id, lease).catch(() => {});
        if (!controller.signal.aborted) sink.close();
      }
    },
    cancel() { controller.abort(); },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform" },
  });
}

type ReplyOptions = { accountByok?: boolean; locale?: "pt-BR" | "en-US"; examplesOnly?: boolean; requestId?: string };

function providerOperation<T>(db: Database, workspace: string, accountByok: boolean | undefined, operation: () => Promise<T>) {
  return accountByok === true || (accountByok === undefined && config().AI_MODE !== "demo")
    ? store.withAiLease(db.query, workspace, operation) : operation();
}

async function commitVisitorTurn(db: Database, workspace: string, id: string, lease: string, status: Workspace["conversations"][number]["status"],
  count: number, content: string, emit: (text: string) => void, signal: AbortSignal, options: ReplyOptions) {
  const reply = status === "open" ? await (async () => {
    const [current, settings] = await db.transaction(async (query) => [
      await store.thread(query, workspace, id), await store.settings(query, workspace, options.accountByok !== undefined),
    ] as const);
    return (await runAnswer(db, workspace, content, settings, current.messages, emit, signal, options)).reply;
  })() : null;
  signal.throwIfAborted();
  const saved = await measure("persist", () => store.saveTurn(db, workspace, id, lease, content, count === 0,
    reply?.handoff ? "waiting" : status, reply, options.requestId, manipulationSignal(content, reply?.outcome === "blocked")));
  if (reply?.handoff) emit(reply.content);
  return saved;
}

async function runAnswer(db: Database, workspace: string, question: string, settings: Workspace["settings"],
  history: Message[], emit: (text: string) => void, signal: AbortSignal, options: ReplyOptions = {}) {
  const locale = replyLocale(settings, question, history, options.locale);
  const direct = conversationalReply(question, settings, history, locale);
  if (direct) {
    if (!("handoff" in direct)) emit(direct.content);
    return { reply: direct, evidence: [], runtime: null };
  }
  return providerOperation(db, workspace, options.accountByok, async () => {
  const runtime = options.examplesOnly ? demoRuntime : await credentials.runtimeFor(db.query, workspace, options.accountByok);
  const contextual = contextualQuery(question, history);
  const expanded = runtime.kind === "demo" ? extractiveQuery(contextual) : contextual;
  let search = expanded;
  let evidence = await measure("retrieve", () => retrieve(db.query, workspace, search, signal, runtime, options.examplesOnly));
  if (!evidence.length && (search !== question || (runtime.kind === "generative" && settings.profile?.company &&
    /\b(?:program[am]?|selec[aã]o|process[eo]|etapas|stages)\b/i.test(question)))) {
    search = search !== question ? question : `${question}\n${settings.profile?.company}`;
    evidence = await measure("retrieve", () => retrieve(db.query, workspace, search, signal, runtime, options.examplesOnly));
  }
  const reply = await measure("generate", () => answer(question, evidence, settings, history, emit, signal, runtime, locale, search));
  return { reply, evidence, runtime };
  });
}

async function upload(db: Database, workspace: string, request: NextRequest, accountByok?: boolean) {
  await store.chargeMutation(db, workspace, "upload", accountByok !== undefined);
  const body = await boundedBody(request, LIMITS.uploadBytes + 8192);
  const form = await body.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw new AppError(400, "missing_file", "Select a document to import.");
  const document = await measure("extract", () => extract(file));
  return providerOperation(db, workspace, accountByok, async () => {
    const runtime = await credentials.runtimeFor(db.query, workspace, accountByok);
    const [{ duplicate, count }] = await db.query<{ duplicate: boolean; count: number }>(
      `SELECT coalesce(bool_or(digest = $2), false) AS duplicate, count(*)::int AS count
      FROM contextai.documents WHERE workspace = $1`, [workspace, document.digest]);
    if (duplicate) throw new AppError(409, "duplicate_file", "This document is already indexed.");
    if (count >= LIMITS.documents) throw new AppError(409, "library_full", "Remove a document before importing another.");
    await store.chargeDocumentEmbeddings(db.query, document.passages.length, accountByok !== undefined ? workspace : undefined);
    const vectors = await embeddings(document.passages.map((passage) => passage.content), "document", request.signal, runtime);
    return json(await store.importDocument(db, workspace, document, vectors, vectorSpace(runtime)), 201);
  });
}

async function verifyGemini(runtime: Runtime, signal: AbortSignal) {
  if (runtime.kind !== "generative") throw new AppError(409, "credential_required", "Configure Gemini before testing.");
  const { generateText } = await import("ai");
  await embeddings(["ContextAI calibration fixture"], "query", signal, runtime);
  const result = await measure("generate", () => generateText({ model: runtime.provider.language, prompt: "Reply with OK.", maxOutputTokens: 24,
    maxRetries: 0, abortSignal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    providerOptions: { google: { thinkingConfig: { thinkingLevel: "minimal" } } } }));
  if (result.finishReason === "error") throw new AppError(503, "provider_unavailable", "Gemini could not complete the connection test.");
}

async function reindex(db: Database, workspace: string, signal: AbortSignal, accountByok?: boolean) {
  const runtime = await credentials.runtimeFor(db.query, workspace, accountByok);
  const model = vectorSpace(runtime);
  const rows = await db.query<{ id: string; content: string }>(`SELECT id, content FROM contextai.chunks
    WHERE workspace = $1 AND embedding_model <> $2 ORDER BY document, position LIMIT 96`, [workspace, model]);
  if (!rows.length) return json({ count: 0 });
  await store.chargeDocumentEmbeddings(db.query, rows.length, accountByok !== undefined ? workspace : undefined);
  const vectors = await embeddings(rows.map((row) => row.content), "document", signal, runtime);
  const updated = await db.query(`UPDATE contextai.chunks c SET embedding_model = $2, embedding = data.embedding::extensions.vector
    FROM jsonb_to_recordset($3::jsonb) AS data(id uuid, embedding text) WHERE c.workspace = $1 AND c.id = data.id
      AND c.embedding_model <> $2 RETURNING c.id`,
  [workspace, model, JSON.stringify(rows.map((row, index) => ({ id: row.id, embedding: JSON.stringify(vectors[index]) })))]);
  return json({ count: updated.length });
}

async function dispatch(request: NextRequest, path: string[]) {
  if (path[0] === "auth" || path[0] === "private") {
    const env = requireAuthConfig();
    if (request.method !== "GET") forbidCrossOrigin(request, env.origin);
    if (!matchesAccountOrigin(env, request.headers, request.nextUrl.host)) {
      throw new AppError(403, "account_origin_forbidden", "Open the canonical workspace URL to access your account.");
    }
    if (path.length === 1 && path[0] === "auth" && request.method === "POST") {
      const action = await readJson(request, accountAction);
      if (action.action === "signup" && !pilotCountryAllowed(env, request.headers)) {
        throw new AppError(403, "auth_signup_region", "The pilot is available in Brazil.");
      }
      return json(await handleAccountAction(action));
    }
    const user = await measure("auth", verifiedAccount);
    const name = user.user_metadata?.display_name;
    const displayName = typeof name === "string" ? name.trim().slice(0, 60) : undefined;
    if (path.join("/") === "auth/account" && request.method === "GET") {
      return json({ email: user.email, name: displayName ?? "" });
    }
    if (path[0] !== "private") throw new AppError(404, "not_found", "This endpoint does not exist.");
    const databaseConnection = await database();
    await ensureAccountIsolation(databaseConnection);
    const workspace = await privateWorkspace(databaseConnection, user.id);
    const earlierScope = request.headers.get("x-contextai-cache-scope");
    if (earlierScope && earlierScope !== scopeStamp(workspace)) throw new AppError(409, "workspace_changed", "The active workspace changed. Reload before continuing.");
    const byok = env.byok && pilotCountryAllowed(env, request.headers) &&
      (!env.hosted || user.user_metadata?.contextai_pilot_adult === true);
    return dispatchWorkspace(request, path.slice(1), scopedDatabase(databaseConnection, workspace), workspace, byok, user.email, displayName);
  }
  if (request.method !== "GET") forbidCrossOrigin(request);
  if (path[0] === "web") return dispatchWeb(request, path);
  const { AI_MODE: mode } = config();
  if (mode !== "demo" && (!loopbackHost.test(request.nextUrl.hostname) || !loopbackHost.test(request.headers.get("host") ?? ""))) {
    throw new AppError(403, "local_only", "Generative workspaces are only available on a loopback address.");
  }
  const db = await database();
  return dispatchWorkspace(request, path, db, await session(db, request));
}

async function dispatchWeb(request: NextRequest, path: string[]) {
  const [, channelId, action] = path;
  if (path.length !== 3 || !z.uuid().safeParse(channelId).success) {
    throw new AppError(404, "web_channel_missing", "This web channel is unavailable.");
  }
  const { db, workspace } = await webChannel.webAccess(request);
  if (action === "session" && request.method === "POST") {
    const { origin } = await readJson(request, z.object({ origin: webOrigin }).strict());
    const { channel, token } = await webChannel.openVisitor(db, channelId, origin, workspace);
    return json({ token, ...await webChannel.visitorSnapshot(db.query, channel, null) }, 201);
  }
  if (!(action === "thread" && request.method === "GET") && !(action === "message" && request.method === "POST")) {
    throw new AppError(404, "not_found", "This endpoint does not exist.");
  }
  const visitor = await webChannel.requireVisitor(db, channelId, request.headers.get("authorization"),
    request.headers.get("x-contextai-parent"), request.method === "POST", workspace);
  const { channel } = visitor;
  if (action === "thread") {
    if (visitor.version && request.nextUrl.searchParams.get("since") === visitor.version) return new Response(null, {
      status: 204, headers: { "Cache-Control": "no-store" },
    });
    return json(await db.transaction((query) => webChannel.visitorSnapshot(query, channel, visitor.id, visitor.version)));
  }
  const { content, locale, requestId } = await readJson(request, widgetMessageSchema);
  const id = visitor.id ?? await webChannel.startConversation(db, channel, visitor.hash, visitor.origin);
  const lease = randomUUID();
  const turn = await store.reserveWebTurn(db, channel.workspace, id, lease, requestId, content);
  if (turn.kind === "existing") return json(await webChannel.visitorSnapshot(db.query, channel, turn.existing));
  const { status, count } = turn;
  let committed = false;
  try {
    if (workspace && status === "open") await store.chargeMutation(db, workspace, "chat", true);
    const saved = await commitVisitorTurn(db, channel.workspace, id, lease, status, count, content,
      () => {}, request.signal, { examplesOnly: !workspace, accountByok: workspace ? true : undefined, locale, requestId });
    committed = true;
    return json(await webChannel.visitorSnapshot(db.query, channel, saved));
  } finally { if (!committed) await store.releaseTurn(db.query, channel.workspace, id, lease).catch(() => {}); }
}

async function dispatchWorkspace(request: NextRequest, path: string[], db: Database, workspace: string | null,
  accountByok?: boolean, email?: string, displayName?: string) {
  const privateAccount = accountByok !== undefined;
  const mode = privateAccount ? "byok" : config().AI_MODE;
  const route = path.join("/");
  const method = request.method;
  if (route === "workspace" && method === "GET") return workspaceResponse(db, request, workspace, accountByok, email, displayName);
  if (!workspace) throw new AppError(401, "session_required", "Open the workspace to start a session.");
  if (path[0] === "ai" && mode === "demo") throw new AppError(404, "not_found", "This endpoint does not exist.");
  if (route === "ai/unlock" && method === "POST" && !privateAccount) {
    const { token } = await readJson(request, z.object({ token: string(256) }).strict());
    await store.charge(db.query, "local-unlock:minute", 8, 60);
    await credentials.unlockWorkspace(db.query, workspace, token);
    return json(await credentials.connection(db.query, workspace));
  }
  if (mode !== "demo" && !privateAccount) await credentials.requireLocalAccess(db.query, workspace);
  if (route === "integrations/web") {
    if (method === "GET") return json(await webChannel.adminChannel(db.query, workspace, privateAccount));
    if (method === "PUT") {
      const input = await readJson(request, webSettingsSchema);
      return json(await webChannel.saveChannel(db, workspace, privateAccount, { ...input, origins: [...new Set(input.origins)] }));
    }
  }
  if (accountByok === false && path[0] === "ai" && !(route === "ai/credential" && method === "DELETE")) {
    throw new AppError(403, "account_byok_disabled", "Gemini is unavailable for private workspaces on this instance.");
  }
  if (privateAccount && route === "profile" && method === "PATCH") {
    const patch = await readJson(request, z.object({ workspaceName: string(48).refine((value) => !unsafePassage(value)).optional(),
      onboardingHidden: z.boolean().optional(), workspaceMark: z.enum(workspaceMarks).optional() }).strict());
    await store.chargeMutation(db, workspace, "edit", privateAccount);
    return json(await updateAccountProfile(db.query, workspace, patch));
  }
  if (route === "ai/test" && method === "POST") {
    await store.chargeMutation(db, workspace, "chat", privateAccount);
    return providerOperation(db, workspace, accountByok, async () => {
      await verifyGemini(await credentials.runtimeFor(db.query, workspace, accountByok), request.signal);
      const checkedAt = new Date().toISOString();
      if (mode === "byok") await credentials.markConnectionChecked(db.query, workspace, checkedAt);
      return json({ checkedAt });
    });
  }
  if (route === "ai/credential" && mode === "byok") {
    if (method === "DELETE") {
      await store.chargeMutation(db, workspace, "edit", privateAccount);
      return providerOperation(db, workspace, privateAccount ? true : undefined, async () => {
        await credentials.removeCredential(db.query, workspace);
        return json(await credentials.connection(db.query, workspace, accountByok));
      });
    }
    if (method === "PUT") {
      const { key, model } = await readJson(request, credentialSchema);
      await store.chargeMutation(db, workspace, "chat", privateAccount);
      return providerOperation(db, workspace, accountByok, async () => {
        const apiKey = key ?? (await credentials.localCredential(db.query, workspace, privateAccount)).key;
        await verifyGemini(await googleRuntime(apiKey, model, privateAccount ? fixedByokEmbedding : configuredEmbeddingModel()), request.signal);
        await credentials.saveCredential(db.query, workspace, apiKey, model);
        return json(await credentials.connection(db.query, workspace, accountByok));
      });
    }
  }
  if (route === "playground" && method === "POST") {
    const payload = await readJson(request, trialSchema);
    await store.chargeMutation(db, workspace, "chat", privateAccount);
    const settings = await withWorkspaceCompany(db, workspace, payload.settings ?? await store.settings(db.query, workspace), privateAccount);
    const history: Message[] = (payload.history ?? []).map(({ role, content, outcome }, index) =>
      ({ id: String(index), role, content, citations: [], outcome: role === "agent" ? outcome ?? null : null, createdAt: "" }));
    const start = performance.now();
    const { reply, evidence, runtime } = await runAnswer(db, workspace, payload.content, settings, history, () => {}, request.signal,
      { accountByok, locale: payload.locale });
    const { handoff, ...response } = reply;
    const result: PlaygroundRun = { ...response, evidence, simulatedHandoff: !!handoff,
      generationModel: runtime?.kind === "generative" ? runtime.provider.generationModel : runtime ? "local-extractive" : "conversation-policy",
      embeddingModel: runtime?.kind === "generative" ? runtime.provider.embeddingModel : runtime ? vectorSpace(runtime) : "none",
      latencyMs: Math.round(performance.now() - start) };
    if (privateAccount) await completeOnboardingStep(db.query, workspace, "playground");
    return json(result);
  }
  if (route === "metrics" && method === "GET") {
    const timeZone = request.nextUrl.searchParams.get("timeZone") ?? "UTC";
    if (!/^[A-Za-z][A-Za-z0-9_+/\-]{0,59}$/.test(timeZone)) {
      throw new AppError(400, "invalid_time_zone", "Choose an IANA time zone.");
    }
    try { new Intl.DateTimeFormat("en", { timeZone }); }
    catch { throw new AppError(400, "invalid_time_zone", "Choose an IANA time zone."); }
    return json(await store.metrics(db.query, workspace, timeZone));
  }
  if (route === "conversations" && method === "GET") return json(await store.conversations(db.query, workspace));
  if (route === "inbox/sync" && method === "GET") {
    const candidate = request.nextUrl.searchParams.get("thread");
    const id = z.uuid().safeParse(candidate).data;
    const since = request.nextUrl.searchParams.get("since");
    return json(await db.transaction(async (query) => {
      const conversations = await store.conversations(query, workspace);
      const match = id && conversations.find((item) => item.id === id);
      const thread = match && new Date(match.updatedAt).toISOString() !== since ? await store.thread(query, workspace, match.id) : null;
      return { conversations, thread };
    }));
  }
  if (route === "conversations" && method === "POST") {
    await store.chargeMutation(db, workspace, "edit", privateAccount);
    return json(await store.createConversation(db, workspace), 201);
  }
  if (route === "settings" && method === "GET") return json(await store.settings(db.query, workspace));
  if (route === "settings" && method === "PUT") {
    const payload = await readJson(request, settingsSchema);
    await store.chargeMutation(db, workspace, "edit", privateAccount);
    return json(await db.transaction(async (query) => {
      const saved = await store.saveSettings(query, workspace, payload);
      if (privateAccount) await completeOnboardingStep(query, workspace, "agent");
      return saved;
    }));
  }
  if (route === "documents" && method === "GET") return json(await store.documents(db.query, workspace));
  if (route === "documents" && method === "POST") return upload(db, workspace, request, accountByok);
  if (route === "documents/reindex" && method === "POST") {
    await store.chargeMutation(db, workspace, "upload", privateAccount);
    return providerOperation(db, workspace, accountByok, () => reindex(db, workspace, request.signal, accountByok));
  }
  const [resource, id, action] = path;
  if (!z.uuid().safeParse(id).success || path.length > 3) {
    throw new AppError(404, "not_found", "This endpoint does not exist.");
  }
  if (resource === "documents" && !action && method === "GET") return json(await store.indexedDocument(db.query, workspace, id));
  if (resource === "documents" && !action && method === "DELETE") {
    await store.chargeMutation(db, workspace, "edit", privateAccount);
    await store.removeDocument(db.query, workspace, id);
    return new Response(null, { status: 204 });
  }
  if (resource === "conversations") {
    if (!action && method === "GET") return json(await store.thread(db.query, workspace, id));
    if (action === "reply" && method === "POST") return streamReply(db, workspace, id, request, accountByok);
    if (action === "operator-reply" && method === "POST") {
      const { content, requestId } = await readJson(request, widgetMessageSchema);
      await store.chargeMutation(db, workspace, "edit", privateAccount);
      const operatorName = displayName && !displayName.includes("@") && !hasSecret(displayName) ? displayName : undefined;
      return json(await store.operatorReply(db, workspace, id, content, operatorName, requestId));
    }
    if (action === "status" && method === "PATCH") {
      const { status } = await readJson(request, statusSchema);
      await store.chargeMutation(db, workspace, "edit", privateAccount);
      return json(await store.setStatus(db, workspace, id, status));
    }
    if (action === "archive" && method === "PATCH") {
      const { archived } = await readJson(request, z.object({ archived: z.boolean() }).strict());
      await store.chargeMutation(db, workspace, "edit", privateAccount);
      return json(await store.setArchived(db, workspace, id, archived));
    }
  }
  throw new AppError(404, "not_found", "This endpoint does not exist.");
}

export async function handle(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return timedResponse(async () => {
    try {
      return await dispatch(request, (await context.params).path);
    } catch (error) {
      const { status, code, message, retryAfter } = publicError(error);
      const response = json({ error: { code, message } }, status);
      if (retryAfter) response.headers.set("Retry-After", String(retryAfter));
      return response;
    }
  });
}
