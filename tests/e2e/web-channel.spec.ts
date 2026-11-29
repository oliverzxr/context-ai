import { expect, test } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";
import type { WebChannel } from "@/lib/contracts";

test("embeds a cited chat on another origin and delivers an Inbox operator reply", async ({ page, browser, baseURL }) => {
  test.setTimeout(45_000);
  let channelId: string | null = null;
  const host = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(`<!doctype html><html lang="en"><title>Fictional store</title><body>
      <script src="${baseURL}/contextai-widget.js" data-channel="${channelId}" defer></script></body></html>`);
  });
  host.listen(0, "127.0.0.1");
  await once(host, "listening");
  const address = host.address();
  if (!address || typeof address === "string") throw new Error("The fictional site did not bind a TCP port.");
  const external = `http://127.0.0.1:${address.port}`;
  const visitor = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
  await page.goto("/demo");
  const nav = page.getByRole("navigation", { name: "Workspace" });
  await nav.getByRole("button", { name: "Agent settings", exact: true }).click();
  await page.getByLabel("Agent name").fill("Nina");
  await page.getByLabel("Include the agent’s name in its first greeting").check();
  await page.getByLabel("Welcome message").fill("Welcome to the Fieldwork support desk.");
  await page.getByRole("button", { name: "Add suggestion" }).click();
  await page.getByLabel("Suggestion 1", { exact: true }).fill("Which returns are accepted?");
  await page.getByRole("button", { name: "Add suggestion" }).click();
  await page.getByLabel("Suggestion 2", { exact: true }).fill("which returns are accepted?");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText(/Each question must be unique/)).toBeVisible();
  await page.getByRole("button", { name: "Remove suggestion 2" }).click();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Agent settings saved.")).toBeVisible();
  await nav.getByRole("button", { name: "Integrations", exact: true }).click();
  await page.getByLabel("Enable web channel").check();
  await page.getByLabel("Allowed website origins").fill(`${baseURL}\n${external}`);
  await page.getByRole("button", { name: "Save channel" }).click();
  await expect(page.getByLabel("Embed code")).toHaveValue(/contextai-widget\.js/);
  const channel = (await (await page.request.get("/api/integrations/web")).json()) as WebChannel;
  channelId = channel.id;
  expect(channel.enabled).toBe(true);
  const frames = await page.request.get(`/embed/${channel.id}`);
  expect(frames.headers()["content-security-policy"]).toContain(`frame-ancestors ${baseURL} ${external}`);
  expect(frames.headers()["x-frame-options"]).toBeUndefined();
  expect((await page.request.get("/")).headers()["x-frame-options"]).toBe("DENY");
  expect((await page.request.post(`/api/web/${channel.id}/session`, { data: { origin: "https://outside.example" } })).status()).toBe(403);
  expect((await page.request.get(`/api/web/${channel.id}/thread`)).status()).toBe(401);

    const site = await visitor.newPage();
    await site.goto(external);
    await site.getByRole("button", { name: "Open support chat" }).click();
    const chat = site.frameLocator("iframe[title='Support chat']");
    await expect(chat.getByText("Welcome to the Fieldwork support desk.", { exact: true })).toBeVisible();
    await expect(chat.getByText(/I’m Nina, the support assistant/)).toHaveCount(0);
    await expect(chat.getByRole("button", { name: "Which returns are accepted?" })).toBeVisible();
    const message = chat.getByRole("textbox", { name: "Your message" });
    const inboxBefore = (await (await page.request.get("/api/conversations")).json()).length;
    expect((await (await page.request.get("/api/metrics")).json()).total).toBe(inboxBefore);
    await message.fill("Qual é o prazo de devolução?");
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => { release = resolve; });
    await site.route("**/api/web/*/message", async (route) => {
      await delayed;
      const saved = await route.fetch();
      expect(saved.ok()).toBe(true);
      await route.fulfill({ status: 502, json: { error: { code: "simulated_lost_response" } } });
    }, { times: 1 });
    await chat.getByRole("button", { name: "Send", exact: true }).click();
    await expect(message).toHaveValue("");
    await expect(chat.getByText("Qual é o prazo de devolução?", { exact: true })).toBeVisible();
    await expect(chat.getByRole("status")).toContainText("Waiting for the assistant");
    release();
    await chat.getByRole("button", { name: "Retry message" }).click();
    await expect(chat.locator('article[data-role="agent"] > p').filter({ hasText: /30 dias/ })).toBeVisible();
    await expect(chat.getByText("Returns & exchanges.md", { exact: true })).toHaveCount(0);
    await expect(chat.getByText("Qual é o prazo de devolução?", { exact: true })).toHaveCount(1);
    await chat.getByRole("button", { name: "Talk to a person" }).click();
    await expect(chat.getByText("Waiting for an operator.")).toBeVisible();
    await nav.getByRole("button", { name: /^Inbox/ }).click();
    await page.reload();
    await page.getByRole("complementary", { name: "Conversation list" }).getByRole("button", { name: /Web visitor/ }).click();
    const thread = page.getByRole("region", { name: "Conversation transcript" });
    await thread.getByRole("button", { name: "Take conversation" }).click();
    await thread.getByRole("textbox", { name: "Reply as operator" }).fill("I can help you with the return.");
    await thread.getByRole("button", { name: "Send", exact: true }).click();
    await expect(chat.getByText("I can help you with the return.")).toBeVisible({ timeout: 12_000 });
    await chat.getByRole("button", { name: "Close chat" }).click();
    await expect(site.getByRole("button", { name: "Open support chat" })).toBeFocused();
    await site.getByRole("button", { name: "Open support chat" }).click();
    await expect(chat.getByText("I can help you with the return.")).toBeVisible();
    if (process.env.CAPTURE_SCREENSHOTS === "1") await chat.locator(".chat").screenshot({ path: "docs/screenshots/widget.png", animations: "disabled" });
    await thread.getByRole("button", { name: "Open customer panel" }).click();
    await expect(page.getByRole("heading", { name: "Relevant context" })).toBeVisible();
    await expect(page.getByRole("figure")).toContainText(/30 days/);
    await page.getByRole("button", { name: "Mark resolved" }).click();
    await expect(chat.getByRole("status")).toContainText("This conversation is closed.", { timeout: 9_000 });
    await expect(message).not.toBeVisible();
    await chat.getByRole("button", { name: "Start a new conversation" }).click();
    await expect(message).toBeVisible();
    await expect(chat.getByText("I can help you with the return.")).toHaveCount(0);
    const prior = (await (await page.request.get("/api/conversations")).json()).find((row: { visitor: string }) => row.visitor === "Web visitor");
    expect(prior.status).toBe("resolved");

    const another = await (await page.request.post(`/api/web/${channel.id}/session`, { data: { origin: external } })).json();
    expect(another.messages).toEqual([]);
    expect((await (await page.request.get("/api/conversations")).json())).toHaveLength(inboxBefore + 1);
    const wrongOrigin = await page.request.get(`/api/web/${channel.id}/thread`, {
      headers: { Authorization: `Bearer ${another.token}`, "X-ContextAI-Parent": baseURL! },
    });
    expect(wrongOrigin.status()).toBe(401);
    await nav.getByRole("button", { name: "Integrations", exact: true }).click();
    await page.getByLabel("Enable web channel").uncheck();
    await page.getByRole("button", { name: "Save channel" }).click();
    await expect(page.getByLabel("Embed code")).toHaveCount(0);
    expect((await page.request.get(`/embed/${channel.id}`)).status()).toBe(404);
  } finally {
    await visitor.close().catch(() => {});
    host.close();
  }
});
