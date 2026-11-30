import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openDatabase, scopedDatabase, type Database } from "@/server/db";
import { accountProfile, privateWorkspace, purgeAccountData, updateAccountProfile } from "@/server/accounts";
import { completeRecovery, grantRecovery } from "@/server/auth-recovery";
import { connection, decryptCredential, localCredential, saveCredential, unlockWorkspace } from "@/server/credentials";
import { config } from "@/server/config";
import { extract } from "@/server/knowledge";
import { demoEmbedding, retrieve } from "@/server/retrieval";
import * as store from "@/server/store";
import { openVisitor, requireVisitor, saveChannel, startConversation, visitorSnapshot } from "@/server/web-channel";

let db: Database;
const first = randomUUID();
const second = randomUUID();
beforeAll(async () => {
  vi.stubEnv("AI_MODE", "demo");
  db = await openDatabase(process.env.CONTEXT_TEST_DATABASE_URL, "memory://", true);
  await store.newWorkspace(db, first);
  await store.newWorkspace(db, second);
});
afterAll(async () => {
  await db?.close();
  vi.unstubAllEnvs();
});

describe("workspace persistence", () => {
  it("applies database-enforced account isolation and cascades account deletion", async () => {
    const owner = randomUUID();
    const otherOwner = randomUUID();
    const owned = await privateWorkspace(db, owner);
    const other = await privateWorkspace(db, otherOwner);
    expect(await privateWorkspace(db, owner)).toBe(owned);
    const alice = scopedDatabase(db, owned);
    const bob = scopedDatabase(db, other);
    const conversation = await store.createConversation(alice, owned);
    await store.chargeMutation(alice, owned, "edit", true);
    await updateAccountProfile(alice.query, owned, { workspaceName: "Private workspace" });
    expect(await accountProfile(alice.query, owned)).toMatchObject({ workspaceName: "Private workspace", onboardingSteps: ["workspace"] });
    const doc = await extract(new File(["Private Lantern replacement kit CR123A"], "Private.txt"));
    const document = await store.importDocument(alice, owned, doc, doc.passages.map(({ content }) => demoEmbedding(content)));
    await expect(store.thread(bob.query, owned, conversation.id)).rejects.toMatchObject({ status: 404 });
    await expect(store.indexedDocument(bob.query, owned, document.id)).rejects.toMatchObject({ status: 404 });
    expect(await bob.query("SELECT id FROM contextai.conversations")).toEqual([]);
    expect(await bob.query("SELECT id FROM contextai.chunks")).toEqual([]);
    expect(await accountProfile(bob.query, owned)).toBeUndefined();
    await expect(bob.query("INSERT INTO contextai.conversations (workspace, title) VALUES ($1, 'Blocked')", [owned])).rejects.toThrow();
    await purgeAccountData(db, owner);
    await expect(privateWorkspace(db, owner)).rejects.toMatchObject({ code: "account_deleting" });
    expect(await alice.query("SELECT id FROM contextai.documents")).toEqual([]);
    expect(await db.query("SELECT id FROM contextai.conversations WHERE workspace = $1", [owned])).toEqual([]);
    expect(await db.query("SELECT bucket FROM contextai.rate_limits WHERE right(bucket, 65) = ':' || $1", [owned])).toEqual([]);
  });

  it("keeps recovery sessions encrypted, inaccessible to workspaces, and rejects expired grants", async () => {
    const owner = randomUUID();
    const workspace = await privateWorkspace(db, owner);
    const session = { user: { id: owner }, access_token: "synthetic-access-token", refresh_token: "synthetic-refresh-token" };
    const secret = "synthetic-server-key";
    const proof = await grantRecovery(db, session, secret);
    const [row] = await db.query<{ proof_hash: string; sealed_session: string }>(
      "SELECT proof_hash, sealed_session FROM contextai.auth_recovery WHERE owner_user_id = $1", [owner]);
    expect(row.proof_hash).not.toBe(proof);
    expect(row.sealed_session).not.toContain(session.access_token);
    await expect(scopedDatabase(db, workspace).query("SELECT sealed_session FROM contextai.auth_recovery")).rejects.toThrow();
    await db.query("UPDATE contextai.auth_recovery SET expires_at = now() - interval '1 second' WHERE owner_user_id = $1", [owner]);
    const update = vi.fn();
    await expect(completeRecovery(db, proof, secret, update)).rejects.toMatchObject({ code: "auth_recovery_expired" });
    expect(update).not.toHaveBeenCalled();
  });

  it("serializes provider calls in a workspace without blocking another workspace", async () => {
    const a = await privateWorkspace(db, randomUUID());
    const b = await privateWorkspace(db, randomUUID());
    const alice = scopedDatabase(db, a);
    const bob = scopedDatabase(db, b);
    let release!: () => void;
    let started!: () => void;
    const entered = new Promise<void>((resolve) => { started = resolve; });
    const firstCall = store.withAiLease(alice.query, a, async () => {
      await new Promise<void>((resolve) => { release = resolve; started(); });
    });
    await entered;
    try {
      await expect(store.withAiLease(alice.query, a, async () => 0)).rejects.toMatchObject({ code: "workspace_ai_busy" });
      await expect(store.withAiLease(bob.query, b, async () => 1)).resolves.toBe(1);
    } finally { release(); await firstCall; }
    await expect(store.withAiLease(alice.query, a, async () => { throw new Error("provider rejected"); })).rejects.toThrow("provider rejected");
    await expect(store.withAiLease(alice.query, a, async () => 2)).resolves.toBe(2);
  });

  it("creates widget conversations lazily and replays a confirmed visitor request exactly once", async () => {
    const workspace = randomUUID();
    const origin = "http://localhost:3000";
    await store.newWorkspace(db, workspace);
    const before = await store.conversations(db.query, workspace);
    const { id } = await saveChannel(db, workspace, false, { enabled: true, origins: [origin], accent: "blue" });
    if (!id) throw new Error("Missing fixture channel");
    const session = await openVisitor(db, id, origin);
    const proof = `Bearer ${session.token}`;
    const visitor = await requireVisitor(db, id, proof, origin, true);
    expect(visitor.id).toBeNull();
    expect(await store.conversations(db.query, workspace)).toHaveLength(before.length);
    const threadId = await startConversation(db, visitor.channel, visitor.hash, origin);
    const lease = randomUUID();
    const requestId = randomUUID();
    const message = "First synthetic widget question";
    const leaseResult = await store.reserveWebTurn(db, workspace, threadId, lease, requestId, message);
    expect(leaseResult.kind).toBe("new");
    await expect(store.setStatus(db, workspace, threadId, "resolved")).rejects.toMatchObject({ code: "conversation_busy" });
    await store.saveTurn(db, workspace, threadId, lease, message, true, "open", {
      content: "A supported answer [1]", citations: [{ id: "sample", name: "internal.txt", page: null, excerpt: "Internal excerpt" }],
      outcome: "grounded",
    }, requestId);
    const replay = await store.reserveWebTurn(db, workspace, threadId, randomUUID(), requestId, message);
    if (replay.kind !== "existing") throw new Error("Duplicate visitor request accepted");
    expect(replay.existing.messages).toHaveLength(2);
    await expect(store.reserveWebTurn(db, workspace, threadId, randomUUID(), requestId, "Changed fixture")).rejects.toMatchObject({ code: "request_conflict" });
    const body = await visitorSnapshot(db.query, visitor.channel, replay.existing);
    expect(body.messages.at(-1)).toMatchObject({ content: "A supported answer" });
    expect(JSON.stringify(body)).not.toMatch(/citations|internal\.txt|Internal excerpt/);
    await store.setStatus(db, workspace, threadId, "resolved");
    await expect(store.reserveWebTurn(db, workspace, threadId, randomUUID(), randomUUID(), message)).rejects.toMatchObject({ code: "conversation_resolved" });
    await expect(requireVisitor(db, id, proof, "http://localhost:3001", false)).rejects.toMatchObject({ code: "web_session_required" });
    await db.query("UPDATE contextai.web_visitors SET created_at=now() - interval '25 hours' WHERE workspace=$1", [workspace]);
    await expect(requireVisitor(db, id, proof, origin, false)).rejects.toMatchObject({ code: "web_session_required" });
  });

  it("indexes a document with pgvector and scopes semantic retrieval to its workspace", async () => {
    const document = await extract(new File(["The alpine lantern uses two CR123A batteries."], "Lantern.txt"));
    const vectors = document.passages.map(({ content }) => demoEmbedding(content));
    const imported = await store.importDocument(db, first, document, vectors);
    expect(imported.chunks).toBe(1);
    await expect(store.indexedDocument(db.query, second, imported.id)).rejects.toMatchObject({ status: 404 });
    await expect(store.importDocument(db, first, document, vectors)).rejects.toMatchObject({ code: "duplicate_file" });
    expect(await retrieve(db.query, first, "What batteries does the alpine lantern use?")).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "Lantern.txt" })]));
    expect(await retrieve(db.query, second, "What batteries does the alpine lantern use?")).toEqual([]);
    await expect(store.removeDocument(db.query, second, imported.id)).rejects.toMatchObject({ status: 404 });
  });

  it("reserves one active turn and persists both messages and the human reply", async () => {
    const before = await store.metrics(db.query, first);
    const conversation = await store.createConversation(db, first);
    await expect(store.setStatus(db, first, conversation.id, "handling")).rejects.toMatchObject({ code: "invalid_transition" });
    const lease = randomUUID();
    await store.reserveTurn(db, first, conversation.id, lease);
    await expect(store.reserveTurn(db, first, conversation.id, randomUUID())).rejects.toMatchObject({ status: 409 });
    await expect(store.thread(db.query, second, conversation.id)).rejects.toMatchObject({ status: 404 });
    await store.saveTurn(db, first, conversation.id, lease, "Do you cover bicycles?", true, "waiting",
      { content: "I need a human to help.", outcome: "insufficient", citations: [] });
    const final = await store.operatorReply(db, first, conversation.id, "I’ll look into this.");
    expect(final.messages.map(({ role }) => role)).toEqual(["visitor", "agent", "operator"]);
    expect(final.status).toBe("handling");
    expect(final.events.map(({ type }) => type)).toEqual(["created", "handoff_automatic", "claimed"]);
    await store.setStatus(db, first, conversation.id, "resolved");
    await expect(store.reserveTurn(db, first, conversation.id, randomUUID())).rejects.toMatchObject({ code: "conversation_resolved" });
    expect(await store.metrics(db.query, first)).toMatchObject({
      total: before.total + 1, resolved: before.resolved + 1, grounded: before.grounded, insufficient: before.insufficient + 1,
    });
  });

  it("applies usage limits atomically under concurrent requests", async () => {
    const bucket = randomUUID();
    const attempts = await Promise.allSettled(Array.from({ length: 4 }, () => store.charge(db.query, bucket, 2, 3600)));
    expect(attempts.filter(({ status }) => status === "fulfilled")).toHaveLength(2);
    expect(attempts.flatMap((attempt) => attempt.status === "rejected" ? [attempt.reason.code] : []))
      .toEqual(["rate_limited", "rate_limited"]);
  });

  it("archives only resolved threads without changing their analytics", async () => {
    const conversation = await store.createConversation(db, second);
    await expect(store.setArchived(db, second, conversation.id, true)).rejects.toMatchObject({ code: "archive_requires_resolved" });
    await store.setStatus(db, second, conversation.id, "resolved");
    const before = await store.metrics(db.query, second, "America/Sao_Paulo");
    const archived = await store.setArchived(db, second, conversation.id, true);
    expect(archived.archivedAt).toBeTruthy();
    expect(archived.events.map(({ type }) => type)).toEqual(["created", "resolved", "archived"]);
    await expect(store.setStatus(db, second, conversation.id, "open")).rejects.toMatchObject({ code: "conversation_archived" });
    expect(await store.metrics(db.query, second, "America/Sao_Paulo")).toEqual(before);
    const restored = await store.setArchived(db, second, conversation.id, false);
    expect(restored.archivedAt).toBeNull();
    expect(restored.events.at(-1)?.type).toBe("restored");
  });

  it("rejects an oversized passage batch before charging the first request", async () => {
    const bucket = randomUUID();
    await expect(store.charge(db.query, bucket, 4, 3600, 5)).rejects.toMatchObject({ code: "rate_limited" });
    await expect(store.charge(db.query, bucket, 4, 3600, 4)).resolves.toBeUndefined();
    await expect(store.charge(db.query, bucket, 4, 3600)).rejects.toMatchObject({ code: "rate_limited" });
  });

  it("binds the local access grant and encrypted Gemini key to one workspace", async () => {
    const token = randomBytes(32).toString("base64url");
    const mockKey = "synthetic-credential-for-a-unit-test";
    const originalDatabaseUrl = process.env.DATABASE_URL;
    vi.stubEnv("AI_MODE", "byok");
    vi.stubEnv("PUBLIC_DEMO", "false");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("CONTEXTAI_LOCAL_ACCESS_TOKEN", token);
    vi.stubEnv("CONTEXTAI_KEY_ENCRYPTION_KEY", randomBytes(32).toString("base64url"));
    try {
      await expect(unlockWorkspace(db.query, first, "wrong access token")).rejects.toMatchObject({ status: 403 });
      await unlockWorkspace(db.query, first, token);
      await saveCredential(db.query, first, mockKey, "gemini-3.1-flash-lite");
      const [row] = await db.query<{ encrypted_key: string }>("SELECT encrypted_key FROM contextai.gemini_credentials WHERE workspace = $1", [first]);
      expect(row.encrypted_key).not.toContain(mockKey);
      expect(() => decryptCredential(second, row.encrypted_key)).toThrow();
      expect(await localCredential(db.query, first)).toMatchObject({ key: mockKey });
      expect(await connection(db.query, second)).toMatchObject({ unlocked: false, keyConfigured: false });
      expect(JSON.stringify(await connection(db.query, first))).not.toContain(mockKey);
      vi.stubEnv("PUBLIC_DEMO", "true");
      vi.stubEnv("DATABASE_URL", "postgresql://test@localhost:5432/contextai");
      expect(config().AI_MODE).toBe("demo");
    } finally {
      vi.stubEnv("DATABASE_URL", originalDatabaseUrl);
      vi.stubEnv("PUBLIC_DEMO", "false");
      vi.stubEnv("AI_MODE", "demo");
    }
  });
});
