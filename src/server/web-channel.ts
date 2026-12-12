import { createHash, randomBytes } from "node:crypto";
import type { Settings, Thread, WebChannel } from "@/lib/contracts";
import { authConfig, config } from "./config";
import { database, ensureAccountIsolation, scopedDatabase, type Database, type Query } from "./db";
import { AppError } from "./errors";
import { charge, chargeBatch, createThread, settings, thread } from "./store";
import { verifiedAccount } from "./auth";
import { privateWorkspace } from "./accounts";
import { measure } from "./timing";

type Channel = Omit<WebChannel, "available" | "id"> & { workspace: string; id: string };
const empty: WebChannel = { id: null, enabled: false, origins: [], accent: "blue", available: false };
const fields = "c.id, c.enabled, c.origins, c.accent, c.workspace";
const tokenFormat = /^[A-Za-z0-9_-]{43}$/;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

export function webDemoAllowed() {
  const env = config();
  return process.env.CONTEXTAI_STAGING !== "true" && env.AI_MODE === "demo" &&
    (env.PUBLIC_DEMO !== "true" || process.env.CONTEXTAI_WEB_DEMO_ENABLED === "true");
}

export function privateWebPreview() {
  if (process.env.CONTEXTAI_PRIVATE_WEB_PREVIEW !== "true") return false;
  const env = authConfig();
  return !!env && !env.hosted && env.byok;
}

export async function webAccess(request: Request) {
  if (privateWebPreview()) {
    const env = authConfig()!;
    const origin = new URL(env.origin);
    if ((request.headers.get("host") ?? new URL(request.url).host) !== origin.host ||
      request.headers.get("sec-fetch-site") === "cross-site") throw missingChannel();
    const owner = await measure("auth", verifiedAccount);
    const connection = await database();
    await ensureAccountIsolation(connection);
    const workspace = await privateWorkspace(connection, owner.id);
    return { db: scopedDatabase(connection, workspace), workspace };
  }
  if (webDemoAllowed()) return { db: await database(), workspace: undefined };
  throw missingChannel();
}

export function exactWebOrigin(origin: string) {
  const url = URL.parse(origin);
  if (!url || url.origin !== origin) return false;
  return url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
}

function forAdmin(data: Channel | undefined): WebChannel {
  return data ? { id: data.id, enabled: data.enabled, origins: data.origins, accent: data.accent, available: true } : { ...empty, available: true };
}

export async function adminChannel(query: Query, workspace: string, privateAccount: boolean) {
  if (privateAccount ? !privateWebPreview() : !webDemoAllowed() || privateWebPreview()) return empty;
  const [data] = await query<Channel>(`SELECT ${fields} FROM contextai.web_channels c WHERE c.workspace = $1`, [workspace]);
  return forAdmin(data);
}

export async function saveChannel(db: Database, workspace: string, privateAccount: boolean, value: Pick<WebChannel, "enabled" | "origins" | "accent">) {
  if (privateAccount ? !privateWebPreview() : !webDemoAllowed() || privateWebPreview()) {
    throw new AppError(403, "web_disabled", "The web channel is not enabled on this instance.");
  }
  if (privateAccount) {
    const local = new URL(authConfig()!.origin);
    if (value.origins.some((origin) => {
      const target = new URL(origin);
      return target.hostname !== local.hostname || target.protocol !== local.protocol;
    })) throw new AppError(400, "web_preview_origin", "Use a localhost origin on the same protocol for the private preview.");
  }
  return db.transaction(async (query) => {
    await charge(query, `web:admin:${workspace}`, 12, 60);
    const [row] = await query<Channel>(`INSERT INTO contextai.web_channels AS c (workspace, enabled, origins, accent)
      SELECT id, $2, $3::text[], $4 FROM contextai.workspaces WHERE id = $1 AND (owner_user_id IS NOT NULL) = $5
      ON CONFLICT (workspace) DO UPDATE SET enabled = EXCLUDED.enabled, origins = EXCLUDED.origins, accent = EXCLUDED.accent
      RETURNING ${fields}`, [workspace, value.enabled, value.origins, value.accent, privateAccount]);
    if (!row) throw missingChannel();
    await query(`DELETE FROM contextai.web_visitors WHERE channel = $1
      AND (NOT $2::boolean OR origin <> ALL($3::text[]))`, [row.id, value.enabled, value.origins]);
    return forAdmin(row);
  });
}

function missingChannel() { return new AppError(404, "web_channel_missing", "This web channel is unavailable."); }
function missingSession() { return new AppError(401, "web_session_required", "Start or reopen the chat to continue."); }

export async function activeChannel(query: Query, id: string, workspace?: string, lock = false) {
  const [row] = await query<Channel>(`SELECT ${fields} FROM contextai.web_channels c
    JOIN contextai.workspaces w ON w.id = c.workspace WHERE c.id = $1 AND c.enabled
    AND CASE WHEN $3::text IS NULL THEN w.owner_user_id IS NULL ELSE w.owner_user_id IS NOT NULL AND w.id = $3 END
    AND (NOT $2::boolean OR w.created_at >= now() - interval '7 days') ${lock ? "FOR UPDATE OF c" : ""}`,
  [id, config().PUBLIC_DEMO === "true", workspace ?? null]);
  if (!row) throw missingChannel();
  return row;
}

export async function openVisitor(db: Database, id: string, origin: string, workspace?: string) {
  return db.transaction(async (query) => {
    const channel = await activeChannel(query, id, workspace, true);
    if (!channel.origins.includes(origin)) throw new AppError(403, "web_origin_forbidden", "This website is outside the channel’s allowed origins.");
    if (workspace) await charge(query, `web:preview:start:${workspace}`, 6, 3600);
    else {
      await charge(query, "web:global:start", 100, 3600);
      await charge(query, `web:start:${id}`, 12, 3600);
    }
    await query("DELETE FROM contextai.web_visitors WHERE channel = $1 AND created_at < now() - interval '24 hours'", [id]);
    const token = randomBytes(32).toString("base64url");
    await query("INSERT INTO contextai.web_visitors (token_hash, workspace, channel, conversation, origin) VALUES ($1, $2, $3, $4, $5)",
      [hash(token), channel.workspace, id, null, origin]);
    return { channel, token };
  });
}

export async function requireVisitor(db: Database, id: string, authorization: string | null, origin: string | null, mutation: boolean, workspace?: string) {
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!tokenFormat.test(token) || !origin || !exactWebOrigin(origin)) throw missingSession();
  const hashed = hash(token);
  return db.transaction(async (query) => {
    const [row] = await query<Channel & { proof: boolean; conversation: string | null; version: string | null }>(`
      SELECT ${fields}, v.token_hash IS NOT NULL AS proof, v.conversation, t.updated_at::text AS version
      FROM contextai.web_channels c JOIN contextai.workspaces w ON w.id = c.workspace
      LEFT JOIN contextai.web_visitors v ON v.workspace=c.workspace AND v.channel=c.id AND v.token_hash=$2
        AND v.origin=$3 AND v.created_at >= now() - interval '24 hours'
      LEFT JOIN contextai.conversations t ON t.workspace=c.workspace AND t.id=v.conversation
      WHERE c.id=$1 AND c.enabled AND CASE WHEN $4::text IS NULL THEN w.owner_user_id IS NULL
        ELSE w.owner_user_id IS NOT NULL AND w.id=$4 END
        AND (NOT $5::boolean OR w.created_at >= now() - interval '7 days')`,
    [id, hashed, origin, workspace ?? null, config().PUBLIC_DEMO === "true"]);
    if (!row) throw missingChannel();
    if (!row.proof || !row.origins.includes(origin)) throw missingSession();
    const kind = mutation ? "write" : "read";
    await chargeBatch(query, [
      ...(!workspace ? [[`web:global:${kind}`, mutation ? 120 : 500, 60] as const] : []),
      [`web:channel:${kind}:${workspace ?? id}`, mutation ? 18 : 180, 60],
      [`web:visitor:${kind}:${hashed}${workspace ? `:${workspace}` : ""}`, mutation ? 8 : 22, 60],
    ]);
    const channel: Channel = { id: row.id, workspace: row.workspace, enabled: row.enabled, origins: row.origins, accent: row.accent };
    return { channel, id: row.conversation, version: row.version, hash: hashed, origin };
  });
}

export async function startConversation(db: Database, channel: Channel, proof: string, origin: string) {
  return db.transaction(async (query) => {
    // Recheck authorization after taking the lock. Disable and session creation serialize on the same channel row.
    const active = await activeChannel(query, channel.id, privateWebPreview() ? channel.workspace : undefined, true);
    if (!active.origins.includes(origin)) throw missingSession();
    const [visitor] = await query<{ conversation: string | null }>(`
      SELECT conversation FROM contextai.web_visitors WHERE workspace=$1 AND channel=$2 AND token_hash=$3
        AND origin=$4 AND created_at >= now() - interval '24 hours' FOR UPDATE`, [channel.workspace, channel.id, proof, origin]);
    if (!visitor) throw missingSession();
    if (visitor.conversation) return visitor.conversation;
    const created = await createThread(query, channel.workspace, "Web visitor", "Web conversation");
    await query("UPDATE contextai.web_visitors SET conversation=$2 WHERE token_hash=$1", [proof, created.id]);
    return created.id;
  });
}

function visitorProfile(value: Settings, accent: WebChannel["accent"]) {
  const { company, avatar, welcome, introduce, suggestions, supportEmail, contactUrl } = value.profile ?? {};
  return { name: value.name, locale: value.replyLanguage ?? "auto", company, avatar, welcome, introduce, suggestions, supportEmail, contactUrl, accent };
}

export async function visitorSnapshot(query: Query, channel: Channel, conversation: string | Thread | null, version?: string | null) {
  const current = typeof conversation === "string" ? await thread(query, channel.workspace, conversation) : conversation;
  const agent = await settings(query, channel.workspace, privateWebPreview());
  const profile = visitorProfile(agent, channel.accent);
  return {
    profile, status: current?.status ?? "open", archived: !!current?.archivedAt, version: version ?? null,
    messages: (current?.messages ?? []).map(({ id, role, content, outcome, operatorName, requestId }) => ({
      id, role, content: role === "agent" ? content.replace(/\s*\[\d+\]/g, "").trim() : content,
      outcome: outcome === "blocked" ? null : outcome, operatorName, requestId,
    })),
  };
}
