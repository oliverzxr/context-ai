import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openDatabase, type Database } from "@/server/db";
import { extract } from "@/server/knowledge";
import { demoEmbedding, retrieve } from "@/server/retrieval";
import * as store from "@/server/store";

let db: Database;
const first = randomUUID();
const second = randomUUID();
beforeAll(async () => {
  vi.stubEnv("AI_MODE", "demo");
  db = await openDatabase(process.env.CONTEXT_TEST_DATABASE_URL);
  await store.newWorkspace(db, first);
  await store.newWorkspace(db, second);
});
afterAll(async () => {
  await db?.close();
  vi.unstubAllEnvs();
});

describe("workspace persistence", () => {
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

  it("rejects an oversized passage batch before charging the first request", async () => {
    const bucket = randomUUID();
    await expect(store.charge(db.query, bucket, 4, 3600, 5)).rejects.toMatchObject({ code: "rate_limited" });
    await expect(store.charge(db.query, bucket, 4, 3600, 4)).resolves.toBeUndefined();
    await expect(store.charge(db.query, bucket, 4, 3600)).rejects.toMatchObject({ code: "rate_limited" });
  });
});
