import { randomUUID } from "node:crypto";
import { statusTransitions, type Citation, type Conversation, type ConversationEvent, type DocumentRecord, type EventType,
  type IndexedDocument, type Metrics, type Outcome, type Settings, type Status, type Thread } from "@/lib/contracts";
import { config, LIMITS } from "./config";
import type { Database, Query } from "./db";
import { AppError } from "./errors";
import type { ExtractedDocument } from "./knowledge";
import { demoEmbeddingId } from "./provider";
import { seedDemo } from "./seed";

const conversationFields = 'id, title, visitor, status, preview, updated_at AS "updatedAt", archived_at AS "archivedAt"';
const documentFields = 'd.id, d.name, d.format, d.size, d.example, d.created_at AS "createdAt"';

const notFound = () => new AppError(404, "not_found", "This conversation or document was not found.");
const busy = () => new AppError(409, "conversation_busy", "A reply is already in progress. Try again shortly.");

async function recordEvent(query: Query, workspace: string, id: string, type: EventType) {
  const [event] = await query<ConversationEvent>(`INSERT INTO contextai.conversation_events (workspace, conversation, type)
    VALUES ($1, $2, $3) RETURNING id, type, created_at AS "createdAt"`, [workspace, id, type]);
  return event;
}

export async function charge(query: Query, bucket: string, limit: number, seconds: number, cost = 1) {
  const now = Math.floor(Date.now() / 1000);
  const remaining = seconds - now % seconds;
  const limitReached = () => new AppError(429, "rate_limited", "Usage limit reached. Please try again later.", remaining);
  if (cost > limit) throw limitReached();
  const window = new Date((now - now % seconds) * 1000).toISOString();
  const rows = await query(`
    INSERT INTO contextai.rate_limits AS r (bucket, window_start, used) VALUES ($1, $2, $3)
    ON CONFLICT (bucket, window_start) DO UPDATE SET used = r.used + EXCLUDED.used
    WHERE r.used + EXCLUDED.used <= $4 RETURNING used`, [bucket, window, cost, limit]);
  if (!rows.length) throw limitReached();
}

export async function chargeBatch(query: Query, quotas: readonly (readonly [string, number, number])[]) {
  const now = Math.floor(Date.now() / 1000);
  const windows = quotas.map(([bucket, cap, seconds]) => ({
    bucket, cap, start: new Date((now - now % seconds) * 1000), retry: seconds - now % seconds,
  }));
  const used = await query<{ bucket: string }>(`
    WITH quota AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS q(bucket text, cap int, start timestamptz))
    INSERT INTO contextai.rate_limits AS r (bucket, window_start, used)
      SELECT bucket, start, 1 FROM quota ORDER BY bucket
    ON CONFLICT (bucket, window_start) DO UPDATE SET used = r.used + 1
      WHERE r.used < (SELECT cap FROM quota WHERE quota.bucket = r.bucket) RETURNING bucket`, [JSON.stringify(windows)]);
  if (used.length !== windows.length) {
    const retry = Math.max(...windows.filter(({ bucket }) => !used.some((row) => row.bucket === bucket)).map((row) => row.retry));
    throw new AppError(429, "rate_limited", "Usage limit reached. Please try again later.", retry);
  }
}

export async function newWorkspace(db: Database, workspace: string) {
  const env = config();
  await db.transaction(async (query) => {
    if (env.PUBLIC_DEMO === "true") {
      await charge(query, "workspaces", 16, 3600);
      await query("DELETE FROM contextai.workspaces WHERE owner_user_id IS NULL AND created_at < now() - interval '7 days'");
      await query("DELETE FROM contextai.rate_limits WHERE window_start < now() - interval '2 days'");
    }
    await query("INSERT INTO contextai.workspaces (id) VALUES ($1)", [workspace]);
    if (env.AI_MODE === "demo") await seedDemo(query, workspace);
  });
}

export async function chargeMutation(db: Database, workspace: string, kind: "chat" | "upload" | "edit", privateAccount = false) {
  const env = config();
  await db.transaction(async (query) => {
    if (privateAccount) {
      await chargeBatch(query, kind === "edit" ? [[`private:edit:minute:${workspace}`, 30, 60]] : [
        [`private:${kind}:minute:${workspace}`, kind === "chat" ? 4 : 2, 60],
        [`private:${kind}:hour:${workspace}`, kind === "chat" ? 16 : 4, 3600],
        [`private:${kind}:day:${workspace}`, kind === "chat" ? 48 : 8, 86400],
      ]);
      return;
    }
    await charge(query, `${kind}:${workspace}`, { chat: 12, upload: 4, edit: 30 }[kind], 60);
    if (env.PUBLIC_DEMO === "true" || env.AI_MODE !== "demo") {
      const hourly = env.AI_MODE === "demo" ? { chat: 240, upload: 10, edit: 500 } : { chat: 16, upload: 4, edit: 500 };
      await charge(query, `global:${kind}:hour`, hourly[kind], 3600);
      if (env.AI_MODE !== "demo" && kind !== "edit") {
        await charge(query, `global:${kind}:minute`, kind === "chat" ? 4 : 2, 60);
        await charge(query, `global:${kind}:day`, kind === "chat" ? 48 : 8, 86400);
      }
    }
  });
}

export async function chargeDocumentEmbeddings(query: Query, passages: number, privateWorkspace?: string) {
  if (privateWorkspace) await charge(query, `private:document-passages:day:${privateWorkspace}`, 96, 86400, passages);
  else if (config().AI_MODE !== "demo") await charge(query, "global:document-passages:day", 96, 86400, passages);
}

export async function withAiLease<T>(query: Query, workspace: string, work: () => Promise<T>): Promise<T> {
  const token = randomUUID();
  const lease = await query(`UPDATE contextai.workspaces SET ai_lease = $2, ai_lease_expires = now() + interval '90 seconds'
    WHERE id = $1 AND (ai_lease_expires IS NULL OR ai_lease_expires <= now()) RETURNING id`, [workspace, token]);
  if (!lease.length) throw new AppError(409, "workspace_ai_busy", "Another AI operation is already running in this workspace.");
  try { return await work(); }
  finally {
    await query(`UPDATE contextai.workspaces SET ai_lease = NULL, ai_lease_expires = NULL
      WHERE id = $1 AND ai_lease = $2`, [workspace, token]).catch(() => {});
  }
}

const visibleConversation = "(visitor <> 'Web visitor' OR preview <> '')";
export const conversations = (query: Query, workspace: string) => query<Conversation>(`
  SELECT ${conversationFields} FROM contextai.conversations WHERE workspace = $1 AND ${visibleConversation}
  ORDER BY updated_at DESC, id`, [workspace]);

export async function thread(query: Query, workspace: string, id: string): Promise<Thread> {
  const [conversation] = await query<Thread>(`
    SELECT ${conversationFields},
      coalesce((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'role', m.role, 'content', m.content,
        'citations', m.citations, 'outcome', m.outcome, 'operatorName', m.operator_name,
        'requestId', m.client_request_id, 'createdAt', m.created_at) ORDER BY m.position)
        FROM contextai.messages m WHERE m.workspace = c.workspace AND m.conversation = c.id), '[]') AS messages,
      coalesce((SELECT jsonb_agg(jsonb_build_object('id', e.id, 'type', e.type, 'createdAt', e.created_at) ORDER BY e.position)
        FROM contextai.conversation_events e WHERE e.workspace = c.workspace AND e.conversation = c.id), '[]') AS events
    FROM contextai.conversations c WHERE c.workspace = $1 AND c.id = $2`, [workspace, id]);
  if (!conversation) throw notFound();
  return conversation;
}

export async function createConversation(db: Database, workspace: string) {
  return db.transaction((query) => createThread(query, workspace));
}

export async function createThread(query: Query, workspace: string, visitor = "Demo visitor", title = "New conversation") {
  await query("SELECT id FROM contextai.workspaces WHERE id = $1 FOR UPDATE", [workspace]);
  const [{ count }] = await query<{ count: number }>(
    `SELECT count(*)::int FROM contextai.conversations WHERE workspace = $1 AND ${visibleConversation}`, [workspace]);
  if (count >= LIMITS.conversations) throw new AppError(409, "inbox_full", "This workspace has reached 50 conversations.");
  const [record] = await query<Conversation>(`
    INSERT INTO contextai.conversations (workspace, title, visitor) VALUES ($1, $2, $3)
    RETURNING ${conversationFields}`, [workspace, title, visitor]);
  const event = await recordEvent(query, workspace, record.id, "created");
  return { ...record, messages: [], events: [event] };
}

export async function settings(query: Query, workspace: string, useWorkspaceName = false): Promise<Settings> {
  const [{ workspaceName, ...record }] = await query<Settings & { workspaceName: string }>(
    'SELECT name, instructions, auto_handoff AS "autoHandoff", tone, reply_language AS "replyLanguage", agent_profile AS profile, workspace_name AS "workspaceName" FROM contextai.workspaces WHERE id = $1', [workspace]);
  return useWorkspaceName && !record.profile?.company ? { ...record, profile: { ...record.profile, company: workspaceName } } : record;
}

export async function saveSettings(query: Query, workspace: string, value: Settings) {
  await query(`UPDATE contextai.workspaces SET name = $2, instructions = $3, auto_handoff = $4,
    tone = coalesce($5, tone), reply_language = coalesce($6, reply_language),
    agent_profile = CASE WHEN $7::jsonb IS NOT NULL THEN agent_profile || $7::jsonb
      WHEN auto_handoff <> $4 THEN agent_profile - 'fallback' ELSE agent_profile END WHERE id = $1`,
    [workspace, value.name, value.instructions, value.profile?.fallback ? value.profile.fallback === "automatic" : value.autoHandoff,
      value.tone ?? null, value.replyLanguage ?? null, value.profile ? JSON.stringify(value.profile) : null]);
  return settings(query, workspace);
}

export const documents = (query: Query, workspace: string) => query<DocumentRecord>(`
  SELECT ${documentFields}, count(c.id)::int AS chunks FROM contextai.documents d
  LEFT JOIN contextai.chunks c ON c.workspace = d.workspace AND c.document = d.id
  WHERE d.workspace = $1 GROUP BY d.workspace, d.id ORDER BY d.created_at DESC, d.name`, [workspace]);

export async function indexedDocument(query: Query, workspace: string, id: string): Promise<IndexedDocument> {
  const [record] = await query<DocumentRecord>(`SELECT ${documentFields} FROM contextai.documents d
    WHERE d.workspace = $1 AND d.id = $2`, [workspace, id]);
  if (!record) throw notFound();
  const passages = await query<IndexedDocument["passages"][number]>(`SELECT position, page, content
    FROM contextai.chunks WHERE workspace = $1 AND document = $2 ORDER BY position`, [workspace, id]);
  return { document: { ...record, chunks: passages.length }, passages };
}

export async function importDocument(db: Database, workspace: string, document: ExtractedDocument, vectors: number[][],
  model = demoEmbeddingId) {
  return db.transaction(async (query) => {
    await query("SELECT id FROM contextai.workspaces WHERE id = $1 FOR UPDATE", [workspace]);
    const [{ count }] = await query<{ count: number }>(
      "SELECT count(*)::int FROM contextai.documents WHERE workspace = $1", [workspace]);
    if (count >= LIMITS.documents) throw new AppError(409, "library_full", "Remove a document before importing another.");
    const [record] = await query<DocumentRecord>(`
      INSERT INTO contextai.documents AS d (workspace, name, format, digest, size)
      VALUES ($1, $2, $3, $4, $5) ON CONFLICT (workspace, digest) DO NOTHING RETURNING ${documentFields}`,
      [workspace, document.name, document.format, document.digest, document.size]);
    if (!record) throw new AppError(409, "duplicate_file", "This document is already indexed.");
    await query(`
      INSERT INTO contextai.chunks (workspace, document, position, page, content, embedding_model, embedding)
      SELECT $1, $2, row.position, row.page, row.content, $3, row.embedding::extensions.vector
      FROM jsonb_to_recordset($4::jsonb) AS row(position integer, page integer, content text, embedding text)`,
      [workspace, record.id, model, JSON.stringify(document.passages.map((passage, position) => ({
        ...passage, position, embedding: JSON.stringify(vectors[position]),
      })))]);
    return { ...record, chunks: document.passages.length };
  });
}

export async function removeDocument(query: Query, workspace: string, id: string) {
  if (!(await query("DELETE FROM contextai.documents WHERE workspace = $1 AND id = $2 RETURNING id", [workspace, id])).length) {
    throw notFound();
  }
}

async function lockThread(query: Query, workspace: string, id: string) {
  const [row] = await query<{ status: Status; active: boolean; archived: boolean }>(`
    SELECT status, coalesce(lease_until > now(), false) AS active, archived_at IS NOT NULL AS archived FROM contextai.conversations
    WHERE workspace = $1 AND id = $2 FOR UPDATE`, [workspace, id]);
  if (!row) throw notFound();
  if (row.active) throw busy();
  return row;
}

async function verifyCapacity(query: Query, workspace: string, id: string, amount: number) {
  const [{ count }] = await query<{ count: number }>(
    "SELECT count(*)::int FROM contextai.messages WHERE workspace = $1 AND conversation = $2", [workspace, id]);
  if (count + amount > LIMITS.messages) {
    throw new AppError(409, "thread_full", "This conversation is full. Start a new conversation.");
  }
  return count;
}

export async function reserveTurn(db: Database, workspace: string, id: string, lease: string) {
  return db.transaction(async (query) => {
    const { status } = await lockThread(query, workspace, id);
    if (status === "resolved") throw new AppError(409, "conversation_resolved", "Reopen this conversation before replying.");
    const count = await verifyCapacity(query, workspace, id, status === "open" ? 2 : 1);
    await query(`
      UPDATE contextai.conversations SET lease_id = $3, lease_until = now() + interval '90 seconds'
      WHERE workspace = $1 AND id = $2`, [workspace, id, lease]);
    return { status, count };
  });
}

export async function releaseTurn(query: Query, workspace: string, id: string, lease: string) {
  await query(`UPDATE contextai.conversations SET lease_id = NULL, lease_until = NULL
    WHERE workspace = $1 AND id = $2 AND lease_id = $3`, [workspace, id, lease]);
}

export async function reserveWebTurn(db: Database, workspace: string, id: string, lease: string, requestId: string | undefined, content: string) {
  return db.transaction(async (query) => {
    const [previous] = requestId ? await query<{ content: string }>(`SELECT content FROM contextai.messages
      WHERE workspace = $1 AND conversation = $2 AND client_request_id = $3`, [workspace, id, requestId]) : [];
    if (previous) {
      if (previous.content !== content) throw new AppError(409, "request_conflict", "This request identifier was already used.");
      return { kind: "existing", existing: await thread(query, workspace, id) } as const;
    }
    const { status } = await lockThread(query, workspace, id);
    // Check again under the conversation row lock in case the initial read raced a commit.
    const [committed] = requestId ? await query<{ content: string }>(`SELECT content FROM contextai.messages
      WHERE workspace = $1 AND conversation = $2 AND client_request_id = $3`, [workspace, id, requestId]) : [];
    if (committed) {
      if (committed.content !== content) throw new AppError(409, "request_conflict", "This request identifier was already used.");
      return { kind: "existing", existing: await thread(query, workspace, id) } as const;
    }
    if (status === "resolved") throw new AppError(409, "conversation_resolved", "This conversation has ended.");
    const count = await verifyCapacity(query, workspace, id, status === "open" ? 2 : 1);
    await query("UPDATE contextai.conversations SET lease_id=$3, lease_until=now() + interval '90 seconds' WHERE workspace=$1 AND id=$2", [workspace, id, lease]);
    return { kind: "new", status, count } as const;
  });
}

export async function saveTurn(db: Database, workspace: string, id: string, lease: string, question: string,
  first: boolean, status: Status, reply: { content: string; outcome: Outcome; citations: Citation[]; handoff?: "automatic" | "requested" | null } | null,
  requestId?: string, security?: "security_blocked" | "security_suspected") {
  return db.transaction(async (query) => {
    const rows = await query(`
      UPDATE contextai.conversations SET preview = $4, title = CASE WHEN $5 THEN $6 ELSE title END,
        status = $7, updated_at = now(), lease_id = NULL, lease_until = NULL
      WHERE workspace = $1 AND id = $2 AND lease_id = $3 RETURNING id`,
      [workspace, id, lease, question, first, question.replace(/\s+/g, " ").slice(0, 62), status]);
    if (!rows.length) throw busy();
    await query("INSERT INTO contextai.messages (workspace, conversation, role, content, client_request_id) VALUES ($1, $2, 'visitor', $3, $4)",
      [workspace, id, question, requestId ?? null]);
    if (security) await recordEvent(query, workspace, id, security);
    if (reply) await query(`
      INSERT INTO contextai.messages (workspace, conversation, role, content, citations, outcome)
      VALUES ($1, $2, 'agent', $3, $4::jsonb, $5)`,
      [workspace, id, reply.content, JSON.stringify(reply.citations), reply.outcome]);
    if (status === "waiting" && reply) {
      if (reply.handoff === "requested") await recordEvent(query, workspace, id, "handoff_manual");
      else if (reply.outcome === "insufficient") await recordEvent(query, workspace, id, "handoff_automatic");
    }
    return thread(query, workspace, id);
  });
}

export async function setStatus(db: Database, workspace: string, id: string, status: Status) {
  return db.transaction(async (query) => {
    const { status: prior, archived } = await lockThread(query, workspace, id);
    if (prior === status) return thread(query, workspace, id);
    if (archived) throw new AppError(409, "conversation_archived", "Restore this conversation before changing its status.");
    if (!statusTransitions[prior].includes(status)) {
      throw new AppError(409, "invalid_transition", "This conversation cannot move directly to that state.");
    }
    await query("UPDATE contextai.conversations SET status = $3, updated_at = now() WHERE workspace = $1 AND id = $2",
      [workspace, id, status]);
    const event: EventType = status === "waiting" ? "handoff_manual" : status === "handling" ? "claimed" :
      status === "resolved" ? "resolved" : prior === "resolved" ? "reopened" : "returned";
    await recordEvent(query, workspace, id, event);
    return thread(query, workspace, id);
  });
}

export async function setArchived(db: Database, workspace: string, id: string, archived: boolean) {
  return db.transaction(async (query) => {
    const current = await lockThread(query, workspace, id);
    if (current.archived === archived) return thread(query, workspace, id);
    if (current.status !== "resolved") throw new AppError(409, "archive_requires_resolved", "Resolve the conversation before archiving.");
    await query(`UPDATE contextai.conversations SET archived_at = CASE WHEN $3::boolean THEN now() ELSE NULL END, updated_at = now()
      WHERE workspace = $1 AND id = $2`, [workspace, id, archived]);
    await recordEvent(query, workspace, id, archived ? "archived" : "restored");
    return thread(query, workspace, id);
  });
}

export async function operatorReply(db: Database, workspace: string, id: string, content: string, operatorName?: string, requestId?: string) {
  return db.transaction(async (query) => {
    const { status } = await lockThread(query, workspace, id);
    const [previous] = requestId ? await query<{ role: string; content: string }>(`SELECT role, content FROM contextai.messages
      WHERE workspace=$1 AND conversation=$2 AND client_request_id=$3`, [workspace, id, requestId]) : [];
    if (previous) {
      if (previous.role !== "operator" || previous.content !== content) throw new AppError(409, "request_conflict", "This request identifier was already used.");
      return thread(query, workspace, id);
    }
    if (status !== "waiting" && status !== "handling") {
      throw new AppError(409, "handoff_required", "Send this conversation to the human queue first.");
    }
    await verifyCapacity(query, workspace, id, 1);
    await query("INSERT INTO contextai.messages (workspace, conversation, role, content, operator_name, client_request_id) VALUES ($1, $2, 'operator', $3, $4, $5)",
      [workspace, id, content, operatorName ?? null, requestId ?? null]);
    await query("UPDATE contextai.conversations SET preview = $3, status = 'handling', updated_at = now() WHERE workspace = $1 AND id = $2",
      [workspace, id, content]);
    if (status === "waiting") await recordEvent(query, workspace, id, "claimed");
    return thread(query, workspace, id);
  });
}

export async function metrics(query: Query, workspace: string, timeZone = "UTC"): Promise<Metrics> {
  const [[counts], [answers], activity] = await Promise.all([
    query<Pick<Metrics, "total" | "waiting" | "handling" | "resolved">>(`
      SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'waiting')::int AS waiting,
        count(*) FILTER (WHERE status = 'handling')::int AS handling,
        count(*) FILTER (WHERE status = 'resolved')::int AS resolved
      FROM contextai.conversations WHERE workspace = $1 AND ${visibleConversation}`, [workspace]),
    query<Pick<Metrics, "grounded" | "insufficient">>(`
      SELECT count(*) FILTER (WHERE outcome = 'grounded')::int AS grounded,
        count(*) FILTER (WHERE outcome IN ('insufficient', 'offered'))::int AS insufficient
      FROM contextai.messages WHERE workspace = $1`, [workspace]),
    query<Metrics["activity"][number]>(`
      SELECT to_char(days.day, 'YYYY-MM-DD') AS day, count(m.id)::int AS count
      FROM generate_series(((now() AT TIME ZONE $2)::date - 6)::timestamp,
        (now() AT TIME ZONE $2)::date::timestamp, interval '1 day') AS days(day)
      LEFT JOIN contextai.messages m ON m.workspace = $1 AND m.created_at >= days.day AT TIME ZONE $2
        AND m.created_at < (days.day + interval '1 day') AT TIME ZONE $2
      GROUP BY days.day ORDER BY days.day`, [workspace, timeZone]),
  ]);
  return { ...counts, ...answers, activity, timeZone };
}
