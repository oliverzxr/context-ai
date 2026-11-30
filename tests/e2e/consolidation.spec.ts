import { expect, test } from "@playwright/test";

test("fits the workspace and opens its evidence at every supported width", async ({ page }) => {
  await page.goto("/demo");
  await expect(page.getByText("Demo mode", { exact: true })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Workspace" });
  for (const width of [390, 768, 880, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await nav.getByRole("button", { name: /^Inbox/ }).click();
    await expect(page.getByRole("button", { name: "New conversation" })).toBeVisible();
    const geometry = await page.evaluate(() => {
      const rect = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();
      return { width: document.documentElement.scrollWidth, nav: rect(".sidebar")?.right, main: rect(".app-main")?.left };
    });
    expect(geometry.width, `Inbox at ${width}px`).toBe(width);
    if (width > 720) expect(geometry.nav).toBeLessThanOrEqual(geometry.main!);
    if (width <= 940) await page.getByRole("button", { name: /Avery Morgan.*Return|Avery Morgan.*Prazo/ }).click();
    await expect(page.getByRole("figure")).toHaveCount(0);
    await page.getByRole("button", { name: /Source 1, Returns/ }).click();
    await expect(page.getByRole("figure")).toBeFocused();
    if (width <= 1240) {
      await expect(page.getByRole("dialog", { name: "Evidence" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("button", { name: /Source 1, Returns/ })).toBeFocused();
    } else {
      await page.getByRole("button", { name: "Close customer panel" }).click();
    }
    for (const name of ["Data", "Insights", "Agent settings", "Settings", "Playground"]) {
      await nav.getByRole("button", { name, exact: true }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${name} at ${width}px`).toBe(width);
    }
  }
});

test("keeps playground responses and simulated handoffs out of support metrics", async ({ page }) => {
  await page.goto("/demo");
  await expect(page.getByText("Demo mode", { exact: true })).toBeVisible();
  const before = await (await page.request.get("/api/metrics")).json();
  await page.getByRole("navigation", { name: "Workspace" }).getByRole("button", { name: "Playground" }).click();
  await page.getByRole("button", { name: "How many days do I have to return my order?" }).click();
  await expect(page.getByRole("textbox", { name: "Test question" })).toHaveValue("How many days do I have to return my order?");
  await page.getByRole("button", { name: "Run test" }).click();
  await page.getByRole("link", { name: "Returns & exchanges.md" }).click();
  const passage = page.locator("blockquote").filter({ hasText: "Returns & exchanges.md" });
  await expect(passage).toBeFocused();
  const unknown = await page.request.post("/api/playground", { data: { content: "What is the diameter of Neptune?" } });
  expect(unknown.ok()).toBe(true);
  expect(await unknown.json()).toMatchObject({ outcome: "insufficient", simulatedHandoff: true, citations: [] });
  expect(await (await page.request.get("/api/metrics")).json()).toEqual(before);
  expect((await page.request.put("/api/ai/credential", { data: {} })).status()).toBe(404);
});

test("archives resolved work, finds it in search and restores its complete history", async ({ page }) => {
  await page.goto("/demo");
  const query = page.getByRole("searchbox", { name: "Search conversations" });
  await query.fill("Casey Lopez");
  await page.getByRole("button", { name: /Casey Lopez/ }).click();
  const metrics = await (await page.request.get("/api/metrics?timeZone=America%2FSao_Paulo")).json();
  expect(metrics.timeZone).toBe("America/Sao_Paulo");
  expect(metrics.activity).toHaveLength(7);
  await page.getByRole("button", { name: "Open customer panel" }).click();
  await page.getByRole("button", { name: "Archive conversation", exact: true }).click();
  await expect(page.getByText("Archived conversation. Restore to return it to the inbox.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Casey Lopez.*Archived/ })).toBeVisible();
  await query.clear();
  await expect(page.getByRole("button", { name: /Casey Lopez.*Archived/ })).toHaveCount(0);
  const archives = page.getByRole("button", { name: "Archived conversations" });
  await archives.click();
  await expect(archives).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /Casey Lopez.*Archived/ })).toBeVisible();
  await page.getByRole("button", { name: "Close customer panel" }).click();
  await page.locator(".thread-status-menu summary").click();
  await page.getByRole("button", { name: "Restore conversation", exact: true }).click();
  await expect(page.getByText("No archived conversations")).toBeVisible();
  await archives.click();
  await query.fill("Casey Lopez");
  await expect(page.getByRole("button", { name: /Casey Lopez.*Resolved/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Source 1, Returns/ })).toBeVisible();
  const after = await (await page.request.get("/api/metrics?timeZone=America%2FSao_Paulo")).json();
  expect(after).toEqual(metrics);
  await page.getByRole("button", { name: "Open customer panel" }).click();
  await page.getByText("Activity history").click();
  const history = page.locator(".conversation-events");
  await expect(history.getByText("Conversation archived", { exact: true })).toBeVisible();
  await expect(history.getByText("Conversation restored to the inbox", { exact: true })).toBeVisible();
});

test("opens the queue from the global search shortcut", async ({ page }) => {
  await page.goto("/demo");
  const nav = page.getByRole("navigation", { name: "Workspace" });
  const insights = nav.getByRole("button", { name: "Insights", exact: true });
  await expect(insights).toBeEnabled();
  await insights.evaluate((button) => {
    (button as HTMLButtonElement).click();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, cancelable: true }));
  });
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
  const search = page.getByRole("searchbox", { name: "Search conversations" });
  await expect(search).toBeFocused();
  await search.fill("Avery Morgan");
  await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible();
  await expect(page.locator(".conversation-item")).toHaveCount(1);
  await expect(page.locator(".conversation-item").first()).toContainText("Avery Morgan");
});

test("refreshes a new visitor on entry to the Inbox and after returning to the tab", async ({ page, baseURL }) => {
  await page.goto("/demo?view=integrations");
  const nav = page.getByRole("navigation", { name: "Workspace" });
  await expect(page.getByRole("heading", { name: "Integrations", exact: true })).toBeVisible();
  await expect(page.getByLabel("Enable web channel")).toBeEnabled();
  const channel = await page.request.put("/api/integrations/web", { data: { enabled: true, origins: [baseURL], accent: "blue" } });
  expect(channel.ok()).toBe(true);
  const endpoint = `/api/web/${(await channel.json()).id}`;
  async function startVisitor(content: string) {
    const session = await page.request.post(endpoint + "/session", { data: { origin: baseURL } });
    expect(session.status()).toBe(201);
    const { token } = await session.json();
    const reply = await page.request.post(endpoint + "/message", {
      headers: { Authorization: `Bearer ${token}`, "X-ContextAI-Parent": baseURL! }, data: { content },
    });
    expect(reply.ok()).toBe(true);
  }

  const { conversations } = await (await page.request.get("/api/workspace")).json();
  const active = conversations.filter(({ archivedAt }: { archivedAt: string | null }) => !archivedAt).length;
  const waiting = conversations.filter(({ status }: { status: string }) => status === "waiting").length;
  await startVisitor("First fictional visitor");
  const inbox = nav.getByRole("button", { name: /^Inbox/ });
  await page.evaluate(() => {
    // Disable the periodic timer without freezing rendering. A wake-up must work before the next tick.
    const schedule = window.setInterval.bind(window);
    Object.defineProperty(window, "setInterval", {
      configurable: true,
      value: (callback: TimerHandler, ms?: number, ...args: unknown[]) => schedule(callback, ms === 4000 || ms === 2500 ? 60_000 : ms, ...args),
    });
  });
  await inbox.click();
  const list = page.getByRole("complementary", { name: "Conversation list" });
  await expect(list.getByRole("button", { name: /First fictional visitor/ })).toBeVisible({ timeout: 2500 });
  await expect(inbox.locator(".nav-count")).toHaveText(String(active + 1));

  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await startVisitor("Talk to a human");
  await expect(list.getByRole("button", { name: /Talk to a human/ })).toHaveCount(0);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
  await expect(list.getByRole("button", { name: /Talk to a human/ })).toBeVisible({ timeout: 2500 });
  await expect(inbox.locator(".nav-count")).toHaveText(String(active + 2));
  await expect(page.locator(".sidebar-queue")).toContainText(`${waiting + 2} awaiting human`);
});

test("persists the inbox preferences and previews indexed PDF passages", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.goto("/demo");
  const nav = page.getByRole("navigation", { name: "Workspace" });
  const row = page.locator(".conversation-item").first();
  await expect(row).toBeVisible();
  const comfortableHeight = await row.evaluate((element) => element.getBoundingClientRect().height);
  await nav.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("Display density").selectOption("compact");
  await page.getByLabel("Send messages with Enter").uncheck();
  await page.getByLabel("Customer panel open by default").check();
  await page.getByLabel("Default queue order").selectOption("oldest");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-density", "compact");
  await nav.getByRole("button", { name: /^Inbox/ }).click();
  expect(await row.evaluate((element) => element.getBoundingClientRect().height)).toBeLessThan(comfortableHeight - 8);
  await expect(page.getByRole("button", { name: "Close customer panel" })).toBeVisible();
  await expect(page.locator(".conversation-item").first()).toContainText("Finley Martin");
  const input = page.getByRole("textbox", { name: "Message as visitor" });
  await input.fill("Draft");
  await input.press("Enter");
  await expect(input).toHaveValue("Draft\n");

  await nav.getByRole("button", { name: "Data", exact: true }).click();
  await page.getByLabel("Document format").selectOption("pdf");
  await expect(page.getByRole("heading", { name: "Shipping handbook.txt" })).toHaveCount(0);
  await page.getByRole("button", { name: "Canvas bag care.pdf", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Passage 1 · Page 1");
  await expect(page.getByRole("dialog")).toContainText("soft brush");
});
