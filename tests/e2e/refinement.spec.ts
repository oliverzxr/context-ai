import { expect, test, type Page } from "@playwright/test";
import type { Metrics } from "../../src/lib/contracts";

async function open(page: Page, name?: string) {
  await page.goto("/demo");
  await expect(page.getByText("Demo mode", { exact: true })).toBeVisible();
  if (name) await page.getByRole("navigation", { name: "Workspace" }).getByRole("button", { name, exact: true }).click();
}

test("keeps named navigation available in the compact sidebar", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const collapse = page.getByRole("button", { name: "Collapse sidebar" });
  await collapse.focus();
  await page.keyboard.press("Enter");
  const expand = page.getByRole("button", { name: "Expand sidebar" });
  await expect(expand).toBeFocused();
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("navigation", { name: "Workspace" }).getByRole("button", { name: "Data" }).click();
  await expect(page.getByRole("heading", { name: "Data" })).toBeFocused();
  await expand.click();
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
});

test("imports a dropped document and reports indexing before adding metadata", async ({ page }) => {
  await open(page, "Data");
  let proceed!: () => void;
  const paused = new Promise<void>((resolve) => { proceed = resolve; });
  await page.route("**/api/documents", async (route) => {
    await paused;
    await route.continue();
  }, { times: 1 });
  const file = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(["Synthetic return labels are available for thirty days."], "Returns labels.txt", { type: "text/plain" }));
    return data;
  });
  try {
    await page.locator(".drop-zone").dispatchEvent("drop", { dataTransfer: file });
    await expect(page.getByRole("status")).toContainText("Indexing Returns labels.txt");
  } finally {
    proceed();
    await file.dispose();
  }
  const row = page.getByRole("row").filter({ hasText: "Returns labels.txt" });
  await expect(row).toContainText("1 passage");
  await expect(row).toContainText("Indexed");
  await expect(row).toContainText(/\d+ B/);
});

test("selects an exact daily metric using the keyboard", async ({ page }) => {
  const metrics = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/metrics" && response.ok());
  await open(page, "Insights");
  const { activity }: Metrics = await (await metrics).json();
  const first = activity[0];
  const date = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(first.day));
  const label = `${first.count} ${first.count === 1 ? "message" : "messages"}`;
  const point = page.getByRole("button", { name: `${date}, ${label}`, exact: true });
  await point.focus();
  await page.keyboard.press("Enter");
  await expect(point).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".activity-summary [aria-live]")).toContainText(label);
});

test("previews the draft handoff rule without sending API requests", async ({ page }) => {
  await open(page, "Agent settings");
  const requests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) requests.push(request.method());
  });
  await page.getByLabel("Agent name").fill("Juniper");
  const nameHeight = await page.getByLabel("Agent name").evaluate((input) => input.getBoundingClientRect().height);
  const companyHeight = await page.getByRole("textbox", { name: /Company name/ }).evaluate((input) => input.getBoundingClientRect().height);
  expect(nameHeight).toBe(companyHeight);
  const identity = page.getByRole("tab", { name: "Identity" });
  await identity.focus();
  await identity.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Behavior" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Behavior" }).press("ArrowRight");
  const preview = page.getByRole("region", { name: "Handoff preview" });
  await expect(preview).toContainText("Needs human");
  await page.getByLabel("When the agent can’t answer").selectOption("message");
  await expect(preview).toContainText("Juniper");
  await expect(preview).toContainText("The conversation stays open");
  await expect(page.getByText("Unsaved changes")).toBeVisible();
  await identity.click();
  await expect(page.getByLabel("Agent name")).toHaveValue("Juniper");
  expect(requests).toEqual([]);
});
