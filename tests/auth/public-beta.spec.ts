import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { PlaygroundRun, Workspace } from "@/lib/contracts";

const password = "BetaFixturePassphrase2026";
const auth = (request: APIRequestContext, data: object) => request.post("/api/auth", { data });
const workspace = async (request: APIRequestContext) => await (await request.get("/api/private/workspace")).json() as Workspace;
const settings = "/api/private/ai/credential";
const connect = (request: APIRequestContext, key: string) =>
  request.put(settings, { data: { key, model: "gemini-3.5-flash-lite" } });
const ask = (request: APIRequestContext, content: string) => request.post("/api/private/playground", { data: { content } });

test.skip(process.env.CONTEXT_TEST_LIVE_GEMINI === "true", "This suite uses two synthetic provider credentials.");

test("keeps signup paused while login, recovery and the demo work", async ({ page, request }) => {
  const email = `paused-${randomUUID()}@example.com`;
  expect((await auth(request, { action: "signup", email, password })).ok()).toBe(true);
  expect((await auth(request, { action: "confirm", email, code: "123456" })).ok()).toBe(true);
  const beta = "http://localhost:3213";
  await expect.poll(async () => (await page.request.get(beta)).status()).toBe(200);
  await page.goto(beta);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText("New registration is currently unavailable.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create an account" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Explore the demo" })).toHaveAttribute("href", "/demo");
  const blocked = await page.request.post(beta + "/api/auth", { data: { action: "signup", email: `new-${email}`, password } });
  expect(blocked.status()).toBe(403);
  expect(await blocked.json()).toMatchObject({ error: { code: "auth_signup_closed" } });
  expect((await page.request.post(beta + "/api/auth", { data: { action: "login", email, password } })).ok()).toBe(true);
  const delivered = await Promise.all(Array.from({ length: 4 }, (_, n) =>
    page.request.post(beta + "/api/auth", { data: { action: "recover", email: `${n}-${email}` } })));
  expect(delivered.map((response) => response.status()).sort()).toEqual([200, 200, 429, 429]);
  expect((await page.request.get(beta + "/api/workspace").then((response) => response.json())).mode).toBe("demo");
});

test("separates two accounts, provider credentials, indexed passages and errors", async ({ browser, baseURL }) => {
  const first = await browser.newContext({ baseURL });
  const second = await browser.newContext({ baseURL });
  try {
    const accounts = [
      { context: first, topic: "Amber", key: "fixture-gemini-amber-1001", days: 11 },
      { context: second, topic: "Cobalt", key: "fixture-gemini-cobalt-3002", days: 17 },
    ];
    const records = [];
    for (const { context, topic, key, days } of accounts) {
      const request = context.request;
      const email = `pilot-${randomUUID()}@example.com`;
      expect((await auth(request, { action: "signup", email, password })).ok()).toBe(true);
      expect((await auth(request, { action: "confirm", email, code: "123456" })).ok()).toBe(true);
      expect((await workspace(request)).ai.keyConfigured).toBe(false);
      const connection = await connect(request, key);
      expect(connection.status()).toBe(200);
      expect(await connection.json()).toMatchObject({ keyConfigured: true, credentialHint: key.slice(-4) });
      expect(await connection.text()).not.toContain(key);
      const name = `${topic} policy.txt`;
      const content = `The fictional ${topic} repair policy covers equipment inspections within ${days} business days.`;
      const document = await request.post("/api/private/documents", { multipart: { file: {
        name, mimeType: "text/plain", buffer: Buffer.from(content),
      } } });
      expect(document.status()).toBe(201);
      const conversation = await request.post("/api/private/conversations");
      expect(conversation.status()).toBe(201);
      records.push({ name, content, documentId: (await document.json()).id, conversationId: (await conversation.json()).id });
    }
    for (const [index, { context, topic }] of accounts.entries()) {
      const owned = records[index];
      const other = records[1 - index];
      const request = context.request;
      expect((await request.get(`/api/private/documents/${other.documentId}`)).status()).toBe(404);
      expect((await request.get(`/api/private/conversations/${other.conversationId}`)).status()).toBe(404);
      const page = await context.newPage();
      await page.goto("/app?view=knowledge");
      await expect(page.getByRole("heading", { name: owned.name })).toBeVisible();
      await expect(page.getByText(other.name, { exact: true })).toHaveCount(0);
      const answer = await ask(request, `How many business days does the ${topic} repair policy give for equipment inspections?`);
      expect(answer.status()).toBe(200);
      const result: PlaygroundRun = await answer.json();
      expect(result.content).toContain(owned.content);
      expect(result.citations).toEqual([expect.objectContaining({ name: owned.name, excerpt: expect.stringContaining(owned.content) })]);
    }
    const rotated = await connect(first.request, "fixture-gemini-amber-2001");
    expect(await rotated.json()).toMatchObject({ credentialHint: "2001" });
    expect((await first.request.delete(settings)).status()).toBe(200);
    expect((await ask(first.request, "How long does the Amber repair inspection take?")).status()).toBe(409);
    expect((await workspace(second.request)).ai).toMatchObject({ keyConfigured: true, credentialHint: "3002" });
    for (const [signal, status, code] of [["quota-test", 429, "provider_rate_limited"], ["outage-test", 503, "provider_unavailable"]] as const) {
      const response = await ask(second.request, `How long does a Cobalt inspection take during ${signal}?`);
      expect(response.status()).toBe(status);
      expect(await response.json()).toMatchObject({ error: { code } });
      expect(await response.text()).not.toContain("Fixture provider diagnostic");
    }
    expect((await auth(second.request, { action: "logout" })).ok()).toBe(true);
    expect((await second.request.get("/api/private/workspace")).status()).toBe(401);
  } finally {
    await first.close();
    await second.close();
  }
});
