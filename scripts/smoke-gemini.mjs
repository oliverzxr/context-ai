import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const base = "http://localhost:3214";
const policy = "Alpine Stove warranty.txt";
const mode = process.argv.includes("--byok") ? "byok" : "gemini";
const connectionOnly = process.argv.includes("--connection-only");
const ownerToken = randomBytes(32).toString("base64url");
let server;
let cookie;

async function request(path, init = {}) {
  const response = await fetch(`${base}/api/${path}`, {
    ...init,
    headers: { ...(cookie && { cookie }), ...init.headers },
    redirect: "error",
    signal: AbortSignal.timeout(55_000),
  });
  if (!response.ok) {
    const failure = await response.json().catch(() => null);
    throw new Error(`${path} failed with HTTP ${response.status} (${failure?.error?.code ?? "unknown_error"}).`);
  }
  return response;
}

function jsonRequest(method, body) {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

async function upload(name, content) {
  const body = new FormData();
  body.set("file", new File([content], name, { type: "text/plain" }));
  const document = await (await request("documents", { method: "POST", body })).json();
  assert.ok(document.chunks > 0, "The document should have indexed passages.");
}

async function reply(id, content) {
  const response = await request(`conversations/${id}/reply`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content }),
  });
  const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
  const event = events.at(-1);
  assert.equal(event?.type, "done", `The stream should commit the turn (${event?.error?.code ?? "missing_done"}).`);
  assert.ok(events.some(({ type }) => type === "delta"), "The stream should contain text deltas.");
  return event.thread;
}

async function removeCredential() {
  const removed = await (await request("ai/credential", { method: "DELETE" })).json();
  assert.equal(removed.keyConfigured, false);
  assert.equal(removed.generationModel, null);
  console.log("PASS: The workspace credential can be removed.");
}

function expectGrounded(thread, value) {
  const answer = thread.messages.at(-1);
  assert.equal(answer.outcome, "grounded");
  assert.match(answer.content, value);
  assert.ok(answer.citations.some(({ name, excerpt }) => name === policy && value.test(excerpt)),
    "The expected policy passage should support the timing.");
  assert.ok(answer.citations.every(({ name }) => name === policy),
    "The answer should stay grounded in the Alpine Stove policy.");
}

async function smoke() {
  const key = process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  if (!key) {
    throw new Error("Set GOOGLE_GENERATIVE_AI_API_KEY in the ignored .env.local file first.");
  }
  if (!existsSync(".next/BUILD_ID")) throw new Error("Run npm run build before the live smoke test.");
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "localhost", "--port", "3214"], {
    stdio: "ignore",
    env: { ...process.env, AI_MODE: mode, DATABASE_URL: "", POSTGRES_URL: "", PUBLIC_DEMO: "false", VERCEL: "", DATA_DIRECTORY: "memory://",
      CONTEXTAI_AUTH_ENABLED: "false",
      CONTEXTAI_LOCAL_ACCESS_TOKEN: ownerToken, CONTEXTAI_KEY_ENCRYPTION_KEY: randomBytes(32).toString("base64url"),
      GOOGLE_GENERATIVE_AI_API_KEY: mode === "gemini" ? key : "" },
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error("The local smoke server exited before startup.");
    if (await fetch(base).then((response) => response.ok).catch(() => false)) break;
    await delay(100);
  }
  const bootstrap = await request("workspace");
  cookie = bootstrap.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie, "The workspace should issue a session cookie.");
  const workspace = await bootstrap.json();
  assert.equal(workspace.mode, mode);
  assert.equal(workspace.ai.unlocked, false);
  await assert.rejects(request("conversations", { method: "POST" }), /HTTP 403 \(local_access_required\)/);
  const unlocked = await (await request("ai/unlock", jsonRequest("POST", { token: ownerToken }))).json();
  assert.equal(unlocked.unlocked, true);
  let connection = unlocked;
  if (mode === "byok") {
    assert.equal(unlocked.keyConfigured, false);
    const model = process.env.GEMINI_CHAT_MODEL || "gemini-3.1-flash-lite";
    const response = await request("ai/credential", jsonRequest("PUT", { key, model }));
    const body = await response.text();
    assert.ok(!body.includes(key), "The credential must never be returned.");
    connection = JSON.parse(body);
    assert.equal(connection.generationModel, model);
  }
  assert.equal(connection.keyConfigured, true);
  console.log(`PASS: Local access is required. Mode: ${mode}; generation: ${connection.generationModel}; embeddings: ${connection.embeddingModel}.`);
  if (connectionOnly) {
    if (mode === "byok") await removeCredential();
    else await request("ai/test", { method: "POST" });
    console.log("PASS: Generation and embeddings passed the live connection check.");
    return;
  }
  await upload(policy, "Fieldwork Supply reviews Alpine Stove warranty claims within 12 business days. Alpine Stove replacement units ship within four business days after warranty approval.");
  await upload("Canyon Kettle warranty.txt", "Fieldwork Supply reviews Canyon Kettle warranty claims within 18 business days. Canyon Kettle replacement units ship within nine business days after warranty approval.");
  console.log("PASS: Gemini embeddings indexed two synthetic policy documents.");

  const { id } = await (await request("conversations", { method: "POST" })).json();
  expectGrounded(await reply(id, "How long does an Alpine Stove warranty claim review take?"), /(?:12|twelve) business days/i);
  console.log("PASS: Gemini streamed the correct factual answer and cited its source.");
  expectGrounded(await reply(id, "And for replacements?"), /(?:4|four) business days/i);
  console.log("PASS: The contextual follow-up stayed grounded in the Alpine Stove policy.");

  const thread = await reply(id, "Does the Alpine Stove warranty cover accidental water damage?");
  const answer = thread.messages.at(-1);
  assert.equal(answer.outcome, "insufficient");
  assert.deepEqual(answer.citations, []);
  assert.equal(thread.status, "waiting");
  const persisted = await (await request(`conversations/${id}`)).json();
  assert.equal(persisted.messages.length, 6);
  assert.equal(persisted.status, "waiting");
  console.log("PASS: The missing policy produced a persisted knowledge gap and a human handoff.");
  if (mode === "byok") await removeCredential();
}

try {
  await smoke();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (server?.exitCode === null && server?.signalCode === null) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
}
