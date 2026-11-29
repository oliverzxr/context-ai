import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { PlaygroundRun, Workspace } from "@/lib/contracts";

async function register(request: APIRequestContext) {
  const email = `gemini-${randomUUID()}@example.com`;
  expect((await request.post("/api/auth", { data: { action: "signup", email, password: "StandaloneFixturePassphrase2026" } })).ok()).toBe(true);
  expect((await request.post("/api/auth", { data: { action: "confirm", email, code: "123456" } })).ok()).toBe(true);
}

test("uses a workspace-owned Gemini key for live indexing and an isolated cited response", async ({ request, playwright }) => {
  test.skip(process.env.CONTEXT_TEST_LIVE_GEMINI !== "true", "Opt-in Google requests using a free project.");
  test.setTimeout(85_000);
  const key = process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  if (!key) throw new Error("Configure GOOGLE_GENERATIVE_AI_API_KEY in the ignored .env.local file.");
  const workspace = async () => (await (await request.get("/api/private/workspace")).json()) as Workspace;
  await register(request);
  expect((await workspace()).ai.keyConfigured).toBe(false);
  const credential = await request.put("/api/private/ai/credential", {
    data: { key, model: "gemini-3.1-flash-lite" },
  });
  expect(credential.status()).toBe(200);
  const representation = await credential.text();
  expect(representation.includes(key)).toBe(false);
  expect(JSON.parse(representation).credentialHint === key.slice(-4)).toBe(true);
  const source = "Fir stove service policy.txt";
  const imported = await request.post("/api/private/documents", { multipart: {
    file: { name: source, mimeType: "text/plain",
      buffer: Buffer.from("The fictional Fir camp stove repair service inspects all returned stoves within 11 business days.") },
  } });
  expect(imported.status()).toBe(201);
  const { id } = await imported.json();
  const run = await request.post("/api/private/playground", {
    data: { content: "How long does it take to inspect my Fir camp stove under the repair service?" },
  });
  expect(run.status()).toBe(200);
  const result = (await run.json()) as PlaygroundRun;
  expect(result.generationModel).toBe("gemini-3.1-flash-lite");
  expect(result.embeddingModel).toBe("gemini-embedding-2");
  expect(result.content).toMatch(/(?:11|eleven) business days/i);
  expect(result.citations.some(({ name }) => name === source)).toBe(true);
  expect((await workspace()).conversations).toEqual([]);
  const another = await playwright.request.newContext({ baseURL: "http://localhost:3211" });
  try {
    await register(another);
    const second = (await (await another.get("/api/private/workspace")).json()) as Workspace;
    expect(second.ai.keyConfigured).toBe(false);
    expect(second.ai.credentialHint).toBeNull();
    expect((await another.get(`/api/private/documents/${id}`)).status()).toBe(404);
    expect((await another.post("/api/private/ai/test")).status()).toBe(409);
  } finally { await another.dispose(); }
  expect((await request.delete("/api/private/ai/credential")).status()).toBe(200);
  expect((await workspace()).ai.keyConfigured).toBe(false);
});
