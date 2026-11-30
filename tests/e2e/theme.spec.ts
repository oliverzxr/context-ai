import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

function navigation(page: Page) {
  return page.getByRole("navigation", { name: "Workspace" });
}

async function openSettings(page: Page) {
  await navigation(page).getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Appearance" })).toBeVisible();
}

async function ready(page: Page) {
  await page.goto("/demo");
  await expect(page.getByText("Demo mode", { exact: true })).toBeVisible();
}

test("defaults to dark and persists an explicit theme without changing system preference", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await ready(page);
  const root = page.locator("html");
  await expect(root).toHaveAttribute("data-theme", "dark");
  await openSettings(page);
  await expect(page.getByRole("radio", { name: "Dark", exact: true })).toBeChecked();
  await page.getByText("Light", { exact: true }).click();
  await expect(root).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(root).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(root).toHaveAttribute("data-theme", "light");
  await openSettings(page);
  await expect(page.getByRole("radio", { name: "Light", exact: true })).toBeChecked();
});

test("selects System by keyboard and follows OS changes across reloads", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await ready(page);
  await openSettings(page);
  const dark = page.getByRole("radio", { name: "Dark", exact: true });
  await dark.focus();
  await page.keyboard.press("ArrowLeft");
  const system = page.getByRole("radio", { name: "System", exact: true });
  await expect(system).toBeFocused();
  await expect(system).toBeChecked();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme-preference", "system");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

for (const theme of ["Dark", "Light"] as const) {
  for (const width of [1440, 320]) {
    test(`checks main views for WCAG A/AA violations in ${theme} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await ready(page);
      await openSettings(page);
      const choice = page.getByRole("radio", { name: theme, exact: true });
      if (!await choice.isChecked()) await page.getByText(theme, { exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme.toLowerCase());
      const scan = async (view: string) => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth), view).toBe(width);
        const result = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
        expect(result.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target }) => target) })), view).toEqual([]);
      };
      await scan("settings");
      await navigation(page).getByRole("button", { name: "Data", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Returns & exchanges.md" })).toBeVisible();
      await scan("knowledge");
      await navigation(page).getByRole("button", { name: "Insights", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Support activity" })).toBeVisible();
      await scan("insights");
      await navigation(page).getByRole("button", { name: "Agent settings", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Chat preview" })).toBeVisible();
      await scan("agent identity");
      await page.getByRole("tab", { name: "AI provider" }).click();
      await expect(page.getByRole("heading", { name: "AI provider" })).toBeVisible();
      await scan("agent settings");
      await navigation(page).getByRole("button", { name: "Playground", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Test session" })).toBeVisible();
      await scan("playground");
      await navigation(page).getByRole("button", { name: /^Inbox/ }).click();
      await scan("inbox");
      if (width < 720) {
        await page.getByRole("button", { name: /Avery Morgan/ }).click();
        await expect(page.getByRole("textbox", { name: "Message as visitor" })).toBeVisible();
        await scan("mobile conversation");
        await page.getByRole("button", { name: "Source 1, Returns & exchanges.md" }).click();
        await expect(page.getByRole("figure")).toBeVisible();
        await expect(page.getByRole("figure")).toBeFocused();
        await scan("mobile evidence");
      }
    });
  }
}
