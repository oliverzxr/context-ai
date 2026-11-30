import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import type { Metrics, Workspace } from "../../src/lib/contracts";
import { textPdf } from "../fixtures/text-pdf";

async function ready(page: Page) {
  await page.goto("/demo");
  await expect(page.getByText("Demo mode")).toBeVisible();
}

async function message(page: Page, label: string, text: string) {
  await page.getByRole("textbox", { name: label }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}

async function capture(page: Page, name: string, fullPage = false) {
  if (process.env.CAPTURE_SCREENSHOTS !== "1") return;
  await mkdir("docs/screenshots", { recursive: true });
  await page.screenshot({ path: `docs/screenshots/${name}.png`, fullPage, animations: "disabled" });
}

test("streams a cited answer, persists it, and shows accessible evidence", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await ready(page);
  await expect(page.getByRole("heading", { name: "Avery Morgan" })).toBeVisible();
  await page.getByRole("button", { name: "Open customer panel" }).click();
  await expect(page.getByRole("figure")).toContainText("accepts returns within 30 days");
  const accessibility = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(accessibility.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))).toEqual([]);
  await capture(page, "inbox");

  await page.getByRole("button", { name: "New conversation", exact: true }).click();
  await message(page, "Message as visitor", "How long does standard shipping take?");
  await expect(page.getByText("Streaming reply…")).toBeVisible();
  await expect(page.getByRole("button", { name: "Source 1, Shipping handbook.txt" })).toBeVisible();
  await page.getByRole("button", { name: "Source 1, Shipping handbook.txt" }).click();
  await expect(page.getByRole("figure")).toContainText("3–5 business days");
  await page.reload();
  await expect(page.getByRole("button", { name: "Source 1, Shipping handbook.txt" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("indexes PDF, text and Markdown and finds the imported PDF page", async ({ page }) => {
  await ready(page);
  await page.getByRole("button", { name: "Data", exact: true }).click();
  const upload = page.getByLabel("Choose a knowledge document");
  for (const file of [
    { name: "Alpine care.pdf", mimeType: "application/pdf", buffer: textPdf("Wash the alpine sleeping bag with a mild detergent.") },
    { name: "Lamp.txt", mimeType: "text/plain", buffer: Buffer.from("The reading lamp has a brass finish.") },
    { name: "Orders.md", mimeType: "text/markdown", buffer: Buffer.from("# Wholesale\n\nOrders ship in cases of twelve.") },
  ]) {
    await upload.setInputFiles(file);
    await expect(page.getByRole("heading", { name: file.name })).toBeVisible();
  }
  await page.getByRole("button", { name: /^Inbox/ }).click();
  await page.getByRole("button", { name: "New conversation", exact: true }).click();
  await message(page, "Message as visitor", "How do I wash the alpine sleeping bag?");
  await expect(page.getByRole("button", { name: "Source 1, Alpine care.pdf" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Conversation transcript" }).getByText("Page 1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Source 1, Alpine care.pdf" }).click();
  await expect(page.getByRole("figure")).toContainText("mild detergent");
  await page.getByRole("button", { name: "Data", exact: true }).click();
  await page.getByRole("button", { name: "Remove Lamp.txt" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Lamp.txt" })).toHaveCount(0);
});

test("hands off unsupported questions, accepts a human reply, and updates metrics", async ({ page }) => {
  await ready(page);
  const before: Metrics = await (await page.request.get("/api/metrics")).json();
  await page.getByRole("button", { name: "New conversation", exact: true }).click();
  await message(page, "Message as visitor", "What is the capital of Iceland?");
  await expect(page.getByText("Knowledge gap", { exact: true })).toBeVisible();
  const transcript = page.getByRole("region", { name: "Conversation transcript" });
  await expect(transcript.getByText("Needs human", { exact: true })).toBeVisible();
  await transcript.getByRole("button", { name: "Take conversation" }).click();
  await expect(transcript.getByText("In human support", { exact: true })).toBeVisible();
  await transcript.getByRole("button", { name: "Visitor", exact: true }).click();
  await message(page, "Message as visitor", "I can wait for the team.");
  await expect(transcript.getByText("I can wait for the team.")).toBeVisible();
  await expect(transcript.locator(".message.reply")).toHaveCount(1);
  await transcript.getByRole("button", { name: "Operator", exact: true }).click();
  await message(page, "Reply as operator", "I can check with our team and follow up.");
  await expect(transcript.getByText("I can check with our team and follow up.")).toBeVisible();
  await page.getByRole("button", { name: "Open customer panel" }).click();
  await page.getByRole("button", { name: "Mark resolved" }).click();
  await expect(page.getByText(/Conversation resolved. Reopen/)).toBeVisible();
  await page.getByText("Activity history").click();
  await expect(page.getByText("Operator took the conversation")).toBeVisible();
  await expect(page.getByText("Automatically sent to the human queue")).toBeVisible();
  await page.getByRole("button", { name: "Insights", exact: true }).click();
  const replies = before.grounded + before.insufficient + 1;
  await expect(page.getByText(`${Math.round(before.grounded / replies * 100)}%`, { exact: true })).toBeVisible();
  await expect(page.getByText(`${before.grounded} of ${replies} agent replies cited evidence`)).toBeVisible();
  await capture(page, "insights");
});

test("persists settings and keeps a knowledge gap open when auto handoff is disabled", async ({ page }) => {
  await ready(page);
  await page.getByRole("button", { name: "Agent settings" }).click();
  await page.getByLabel("Agent name").fill("Juniper");
  await page.getByRole("tab", { name: "Behavior" }).click();
  await page.getByLabel("Reply instructions").fill("Use short sentences.");
  await page.getByRole("tab", { name: "Human support" }).click();
  await page.getByLabel("When the agent can’t answer").selectOption("message");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Agent settings saved.")).toBeVisible();
  await page.reload();
  await page.getByRole("navigation", { name: "Workspace" }).getByRole("button", { name: /^Inbox/ }).click();
  await expect(page.getByRole("region", { name: "Conversation transcript" }).getByText("Juniper", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "New conversation", exact: true }).click();
  await message(page, "Message as visitor", "Who invented the telescope?");
  await expect(page.getByText(/You can ask a different question/)).toBeVisible();
  await page.getByRole("button", { name: "Open customer panel" }).click();
  await expect(page.getByRole("button", { name: "Send to human" })).toBeVisible();
});

test("keeps browser sessions separate and rejects cross-origin writes", async ({ browser, baseURL }) => {
  const one = await browser.newContext({ baseURL });
  const two = await browser.newContext({ baseURL });
  try {
    const response = await one.request.get("/api/workspace");
    expect(response.ok()).toBe(true);
    const { conversations }: Workspace = await response.json();
    const id = conversations[0].id;
    expect((await two.request.get(`/api/conversations/${id}`)).status()).toBe(401);
    expect((await two.request.get("/api/workspace")).ok()).toBe(true);
    expect((await two.request.get(`/api/conversations/${id}`)).status()).toBe(404);
    const crossOrigin = await one.request.patch(`/api/conversations/${id}/status`, {
      headers: { origin: "https://example.com" }, data: { status: "resolved" },
    });
    expect(crossOrigin.status()).toBe(403);
  } finally {
    await Promise.all([one.close(), two.close()]);
  }
});

test("opens the inbox and evidence on mobile without horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  await page.getByRole("button", { name: /Avery Morgan/ }).click();
  await expect(page.getByRole("textbox", { name: "Message as visitor" })).toBeVisible();
  await page.getByRole("button", { name: "Source 1, Returns & exchanges.md" }).click();
  await expect(page.getByRole("figure")).toContainText("original packaging");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await capture(page, "mobile-inbox", true);
  await page.getByRole("button", { name: "Back to conversation", exact: true }).click();
  await expect(page.getByRole("button", { name: "Source 1, Returns & exchanges.md" })).toBeFocused();
  await page.getByRole("button", { name: "Back to conversations" }).click();
  await expect(page.getByRole("searchbox", { name: "Search conversations" })).toBeVisible();
  await page.getByRole("button", { name: /Jamie Park/ }).click();
  await expect(page.getByRole("heading", { name: "Jamie Park", exact: true })).toBeFocused();
});
