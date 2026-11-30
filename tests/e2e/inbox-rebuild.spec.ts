import { expect, test } from "@playwright/test";

test("localizes the workspace and browses the seeded conversation queue", async ({ page }) => {
  await page.goto("/demo");
  await expect(page.getByText("Demo mode", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("Interface language").selectOption("pt-BR");
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
  await expect(page.getByRole("heading", { name: "Configurações", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Configurações", exact: true })).toBeVisible();
  await page.getByRole("navigation", { name: "Workspace" }).getByRole("button", { name: /^Inbox/ }).click();

  await expect(page.getByText("Modo demonstração", { exact: true })).toBeVisible();
  await expect(page.getByText("1–6 de 12 conversas")).toBeVisible();
  await page.getByRole("button", { name: "Próxima página" }).click();
  await expect(page.getByRole("button", { name: /Robin Chen/ })).toBeVisible();
  await expect(page.getByText("7–12 de 12 conversas")).toBeVisible();

  await page.getByRole("button", { name: "Humanas 2", exact: true }).click();
  await expect(page.getByRole("button", { name: /Jamie Park/ })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Lista de conversas" }).getByRole("button", { name: /Avery Morgan/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Todas 12", exact: true }).click();

  const search = page.getByRole("searchbox", { name: "Buscar conversas" });
  await search.fill("prazo de devolucao");
  await expect(page.getByText("1 conversa", { exact: true })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Lista de conversas" }).getByRole("button", { name: /Avery Morgan/ })).toBeVisible();

  await search.clear();
  await page.getByRole("button", { name: "Nova conversa", exact: true }).click();
  await page.getByRole("textbox", { name: "Mensagem como visitante" }).fill("Qual é o prazo da entrega padrão?");
  await page.getByRole("button", { name: "Enviar", exact: true }).click();
  await expect(page.getByRole("button", { name: /Fonte 1, Shipping handbook\.txt/ })).toBeVisible();

  await page.getByRole("button", { name: "Configurações", exact: true }).click();
  await page.getByLabel("Idioma da interface").selectOption("en");
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
});
