import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";

const password = "SampleFixturePassphrase2026";
const login = (request: APIRequestContext, data: object) => request.post("/api/auth", { data });
const email = () => `account-${randomUUID()}@example.com`;

test("verifies email, protects workspaces, resets passwords and removes the account", async ({ page, browser }) => {
  const first = email();
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Email", { exact: true }).fill(first);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(page.getByRole("heading", { name: "Verify your email" })).toBeVisible();
  expect((await login(page.request, { action: "login", email: first, password })).status()).toBe(403);
  expect((await page.request.get("/api/private/workspace")).status()).toBe(401);
  await page.getByLabel("Verification code").fill("123456");
  await page.getByRole("button", { name: "Verify your email" }).click();
  await expect(page.getByRole("heading", { name: "Set up your workspace" })).toBeVisible();
  const initialWorkspace = await (await page.request.get("/api/private/workspace")).json();
  expect(initialWorkspace.settings).toMatchObject({ name: "Assistente", instructions: "" });
  const created = await page.request.post("/api/private/conversations");
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  await page.getByRole("button", { name: "Name workspace" }).click();
  await page.getByLabel("Workspace name").fill("Fieldwork Private");
  await page.getByLabel("Workspace mark").selectOption("initials");
  await page.getByRole("button", { name: "Save workspace" }).click();
  await expect(page.getByText("Fieldwork Private", { exact: true }).first()).toBeVisible();
  await expect(page.locator(".workspace-mark[data-mark='initials']")).toHaveText("FP");
  await page.reload();
  await expect(page.locator(".workspace-mark[data-mark='initials']")).toHaveText("FP");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  expect((await page.context().cookies()).some((cookie) => cookie.name.startsWith("contextai-auth") && cookie.httpOnly && cookie.sameSite === "Lax")).toBe(true);

  const stranger = await browser.newContext();
  try {
    const second = email();
    expect((await login(stranger.request, { action: "signup", email: second, password })).ok()).toBe(true);
    expect((await login(stranger.request, { action: "confirm", email: second, code: "123456" })).ok()).toBe(true);
    expect((await stranger.request.get(`/api/private/conversations/${id}`)).status()).toBe(404);
    expect((await stranger.request.patch(`/api/private/conversations/${id}/status`, { data: { status: "resolved" } })).status()).toBe(404);
    expect((await stranger.request.get("/api/private/workspace").then((reply) => reply.json())).conversations).toEqual([]);
  } finally { await stranger.close(); }

  await page.getByRole("link", { name: "Manage account" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect((await page.request.get("/api/private/workspace")).status()).toBe(401);
  await page.getByRole("button", { name: "Forgot your password?" }).click();
  await page.getByLabel("Email", { exact: true }).fill(first);
  await page.getByRole("button", { name: "Send recovery code" }).click();
  const replacement = "AnotherFixturePassphrase2026";
  await page.getByLabel("Verification code").fill("654321");
  await page.getByLabel("New password", { exact: true }).fill(replacement);
  await page.getByRole("button", { name: "Set a new password" }).click();
  await expect(page.getByText("Password updated. Sign in again.")).toBeVisible();
  expect((await login(page.request, { action: "login", email: first, password })).ok()).toBe(false);
  expect((await login(page.request, { action: "login", email: first, password: replacement })).ok()).toBe(true);
  expect((await page.request.get(`/api/private/conversations/${id}`)).ok()).toBe(true);
  await page.goto("/account");
  await page.getByRole("button", { name: "Delete account" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Confirm your email").fill(first);
  await dialog.getByLabel("Current password").fill(replacement);
  await dialog.getByRole("button", { name: "Delete account" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect((await login(page.request, { action: "login", email: first, password: replacement })).ok()).toBe(false);
});

test("keeps the recruiter demo separate and protects credential routes", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Explore the demo" }).click();
  await expect(page.getByText("Demo mode", { exact: true })).toBeVisible();
  expect((await page.request.get("/api/private/workspace")).status()).toBe(401);
  expect((await page.request.put("/api/ai/credential", { data: {} })).status()).toBe(404);
  expect((await page.request.put("/api/private/ai/credential", { data: {} })).status()).toBe(401);
  expect((await page.request.post("/api/auth", { headers: { Origin: "https://another.example.com" }, data: { action: "logout" } })).status()).toBe(403);
});

test("keeps the entry form accessible in a narrow viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const scan = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(scan.violations.map(({ id }) => id)).toEqual([]);
  await page.getByLabel("Interface language").selectOption("pt-BR");
  await expect(page.getByRole("heading", { name: "Entrar" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Experimentar demonstração" })).toBeVisible();
});
