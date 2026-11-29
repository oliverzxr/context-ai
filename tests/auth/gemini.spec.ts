import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { PlaygroundRun, Workspace } from "@/lib/contracts";
import { textPdf } from "../fixtures/text-pdf";

async function register(request: APIRequestContext) {
  const email = `gemini-${randomUUID()}@example.com`;
  expect((await request.post("/api/auth", { data: { action: "signup", email, password: "StandaloneFixturePassphrase2026" } })).ok()).toBe(true);
  expect((await request.post("/api/auth", { data: { action: "confirm", email, code: "123456" } })).ok()).toBe(true);
}

test("uses a workspace-owned Gemini key for live indexing and an isolated cited response", async ({ request, playwright }) => {
  test.skip(process.env.CONTEXT_TEST_LIVE_GEMINI !== "true", "Opt-in Google requests using a free project.");
  test.setTimeout(120_000);
  const key = process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  if (!key) throw new Error("Configure GOOGLE_GENERATIVE_AI_API_KEY in the ignored .env.local file.");
  const workspace = async () => (await (await request.get("/api/private/workspace")).json()) as Workspace;
  await register(request);
  expect((await workspace()).ai.keyConfigured).toBe(false);
  const credential = await request.put("/api/private/ai/credential", {
    data: { key, model: "gemini-3.1-flash-lite" },
  });
  if (!credential.ok()) {
    const { error } = await credential.json();
    throw new Error(`Gemini 3.1 connection returned HTTP ${credential.status()} (${error?.code ?? "unknown"}).`);
  }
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
  const program = "Selecao Orbita.md";
  const selection = await request.post("/api/private/documents", { multipart: {
    file: { name: program, mimeType: "text/markdown", buffer: Buffer.from(
      "# Programa Órbita\n\nO programa fictício de estágio Órbita seleciona candidatos em três etapas: formulário online, desafio de lógica e entrevista com a equipe.") },
  } });
  expect(selection.status()).toBe(201);
  const previousQuestion = "Como funciona o processo seletivo do programa fictício de estágio Órbita?";
  const contextual = await request.post("/api/private/playground", { data: {
    content: "Quais são as etapas?", locale: "pt-BR", history: [{ role: "visitor", content: previousQuestion }],
  } });
  expect(contextual.status()).toBe(200);
  const followUp = await contextual.json() as PlaygroundRun;
  expect(followUp.content).toMatch(/formul[áa]rio|desafio de l[óo]gica|entrevista/i);
  expect(followUp.citations.some(({ name }) => name === program)).toBe(true);
  expect((await workspace()).conversations).toEqual([]);
  const origin = "http://localhost:3211";
  const channel = await request.put("/api/private/integrations/web", { data: { enabled: true, origins: [origin], accent: "blue" } });
  expect(channel.status()).toBe(200);
  const setup = `/api/web/${(await channel.json()).id}`;
  const visit = await request.post(setup + "/session", { data: { origin } });
  expect(visit.status()).toBe(201);
  const { token } = await visit.json();
  const widget = await request.post(setup + "/message", {
    headers: { Authorization: `Bearer ${token}`, "X-ContextAI-Parent": origin },
    data: { content: "How long does it take to inspect my Fir camp stove under the repair service?" },
  });
  expect(widget.status()).toBe(200);
  if (process.env.CONTEXTAI_SERVER_TIMING === "true") {
    for (const [stage, response] of [["connect", credential], ["upload", imported], ["playground", run], ["widget", widget]] as const) {
      console.log(`${stage}: ${response.headers()["server-timing"] ?? "unavailable"}`);
    }
  }
  const last = (await widget.json()).messages.at(-1);
  expect(last.content).toMatch(/(?:11|eleven) business days/i);
  expect(last).not.toHaveProperty("citations");
  expect(last.content).not.toMatch(/\[\d+\]/);
  const operator = await workspace();
  expect(operator.conversations).toHaveLength(1);
  expect(operator.thread?.messages.at(-1)?.citations.some(({ name }) => name === source)).toBe(true);
  const another = await playwright.request.newContext({ baseURL: "http://localhost:3211" });
  try {
    await register(another);
    const second = (await (await another.get("/api/private/workspace")).json()) as Workspace;
    expect(second.ai.keyConfigured).toBe(false);
    expect(second.ai.credentialHint).toBeNull();
    expect((await another.get(`/api/private/documents/${id}`)).status()).toBe(404);
    expect((await another.post("/api/private/ai/test")).status()).toBe(409);
    const secondKey = await another.put("/api/private/ai/credential", { data: { key, model: "gemini-3.5-flash-lite" } });
    if (!secondKey.ok()) {
      const { error } = await secondKey.json();
      throw new Error(`Gemini 3.5 connection returned HTTP ${secondKey.status()} (${error?.code ?? "unknown"}).`);
    }
    const pdf = await another.post("/api/private/documents", { multipart: {
      file: { name: "Synthetic guide.pdf", mimeType: "application/pdf",
        buffer: textPdf("The fictional west observatory uses blue badges for staff check-in.") },
    } });
    expect(pdf.status()).toBe(201);
    const pdfId = (await pdf.json()).id;
    expect((await request.get(`/api/private/documents/${pdfId}`)).status()).toBe(404);
    const index = await another.get(`/api/private/documents/${pdfId}`);
    expect(index.status()).toBe(200);
    expect(JSON.stringify(await index.json())).toContain("blue badges");
    expect((await another.delete(`/api/private/documents/${pdfId}`)).ok()).toBe(true);
    expect((await another.get(`/api/private/documents/${pdfId}`)).status()).toBe(404);
    expect((await another.delete("/api/private/ai/credential")).ok()).toBe(true);
  } finally { await another.dispose(); }
  expect((await request.delete("/api/private/ai/credential")).status()).toBe(200);
  expect((await workspace()).ai.keyConfigured).toBe(false);
});
