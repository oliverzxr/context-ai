import { createHash, randomBytes } from "node:crypto";
import type { Settings, Thread, WebChannel } from "@/lib/contracts";
import { config } from "./config";
import type { Database, Query } from "./db";
import { AppError } from "./errors";
import { charge, createThread, settings, thread } from "./store";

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

export function exactWebOrigin(origin: string) {
  const url = URL.parse(origin);
  if (!url || url.origin !== origin) return false;
  return url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
}

function forAdmin(data: Channel | undefined): WebChannel {
  return data ? { id: data.id, enabled: data.enabled, origins: data.origins, accent: data.accent, available: true } : { ...empty, available: true };
}

export async function adminChannel(query: Query, workspace: string, privateAccount: boolean) {
  if (privateAccount || !webDemoAllowed()) return empty;
  const [data] = await query<Channel>(`SELECT ${fields} FROM contextai.web_channels c WHERE c.workspace = $1`, [workspace]);
  return forAdmin(data);
}

export async function saveChannel(db: Database, workspace: string, privateAccount: boolean, value: Pick<WebChannel, "enabled" | "origins" | "accent">) {
  if (privateAccount || !webDemoAllowed()) throw new AppError(403, "web_disabled", "The web channel is available only in the fictional demo.");
  return db.transaction(async (query) => {
    await charge(query, `web:admin:${workspace}`, 12, 60);
    const [row] = await query<Channel>(`INSERT INTO contextai.web_channels AS c (workspace, enabled, origins, accent)
      SELECT id, $2, $3::text[], $4 FROM contextai.workspaces WHERE id = $1 AND owner_user_id IS NULL
      ON CONFLICT (workspace) DO UPDATE SET enabled = EXCLUDED.enabled, origins = EXCLUDED.origins, accent = EXCLUDED.accent
      RETURNING ${fields}`, [workspace, value.enabled, value.origins, value.accent]);
    if (!row) throw missingChannel();
    await query(`DELETE FROM contextai.web_visitors WHERE channel = $1
      AND (NOT $2::boolean OR origin <> ALL($3::text[]))`, [row.id, value.enabled, value.origins]);
    return forAdmin(row);
  });
}

function missingChannel() { return new AppError(404, "web_channel_missing", "This web channel is unavailable."); }
function missingSession() { return new AppError(401, "web_session_required", "Start or reopen the chat to continue."); }

export async function activeChannel(query: Query, id: string, lock = false) {
  if (!webDemoAllowed()) throw missingChannel();
  const [row] = await query<Channel>(`SELECT ${fields} FROM contextai.web_channels c
    JOIN contextai.workspaces w ON w.id = c.workspace WHERE c.id = $1 AND c.enabled AND w.owner_user_id IS NULL
    AND (NOT $2::boolean OR w.created_at >= now() - interval '7 days') ${lock ? "FOR UPDATE OF c" : ""}`,
  [id, config().PUBLIC_DEMO === "true"]);
  if (!row) throw missingChannel();
  return row;
}

export async function openVisitor(db: Database, id: string, origin: string) {
  return db.transaction(async (query) => {
    const channel = await activeChannel(query, id, true);
    if (!channel.origins.includes(origin)) throw new AppError(403, "web_origin_forbidden", "This website is outside the channel’s allowed origins.");
    await charge(query, "web:global:start", 100, 3600);
    await charge(query, `web:start:${id}`, 12, 3600);
    await query("DELETE FROM contextai.web_visitors WHERE channel = $1 AND created_at < now() - interval '24 hours'", [id]);
    const token = randomBytes(32).toString("base64url");
    const created = await createThread(query, channel.workspace, "Web visitor", "Web conversation");
    await query("INSERT INTO contextai.web_visitors (token_hash, workspace, channel, conversation, origin) VALUES ($1, $2, $3, $4, $5)",
      [hash(token), channel.workspace, id, created.id, origin]);
    return { channel, token, conversation: created };
  });
}

export async function requireVisitor(db: Database, id: string, authorization: string | null, origin: string | null, mutation: boolean) {
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!tokenFormat.test(token) || !origin || !exactWebOrigin(origin)) throw missingSession();
  const hashed = hash(token);
  return db.transaction(async (query) => {
    const channel = await activeChannel(query, id);
    if (!channel.origins.includes(origin)) throw missingSession();
    const [row] = await query<{ conversation: string }>(`SELECT conversation FROM contextai.web_visitors
      WHERE token_hash = $1 AND workspace = $2 AND channel = $3 AND origin = $4 AND created_at >= now() - interval '24 hours'`,
    [hashed, channel.workspace, id, origin]);
    if (!row) throw missingSession();
    const kind = mutation ? "write" : "read";
    await charge(query, `web:global:${kind}`, mutation ? 120 : 500, 60);
    await charge(query, `web:channel:${kind}:${id}`, mutation ? 18 : 180, 60);
    await charge(query, `web:visitor:${kind}:${hashed}`, mutation ? 8 : 22, 60);
    return { channel, id: row.conversation };
  });
}

function visitorProfile(value: Settings, accent: WebChannel["accent"]) {
  const { company, avatar, welcome, introduce, suggestions, supportEmail, contactUrl } = value.profile ?? {};
  return { name: value.name, locale: value.replyLanguage ?? "auto", company, avatar, welcome, introduce, suggestions, supportEmail, contactUrl, accent };
}

export async function visitorSnapshot(query: Query, channel: Channel, conversation: string | Thread) {
  const [current, agent] = await Promise.all([
    typeof conversation === "string" ? thread(query, channel.workspace, conversation) : conversation,
    settings(query, channel.workspace),
  ]);
  return {
    profile: visitorProfile(agent, channel.accent), status: current.status, archived: !!current.archivedAt,
    messages: current.messages.map(({ id, role, content, outcome, citations }) => ({
      id, role, content, outcome, citations: citations.map(({ name, excerpt, page }) => ({ name, excerpt, page })),
    })),
  };
}
