// The Auth browser suite runs the real SDK against these synthetic responses.
// Unknown keys are rejected here and never sent to Google.
const originalFetch = globalThis.fetch;
const tenants = new Map([
  ["fixture-gemini-amber-1001", "Amber"],
  ["fixture-gemini-amber-2001", "Amber"],
  ["fixture-gemini-cobalt-3002", "Cobalt"],
]);

const topic = (text = "") => /amber/i.test(text) ? "Amber" : /cobalt/i.test(text) ? "Cobalt" : undefined;
const fail = (code) => Response.json({ error: { code, message: "Fixture provider diagnostic" } }, { status: code });
const textReply = (text) => Response.json({
  candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }],
});

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname !== "generativelanguage.googleapis.com") return originalFetch(input, init);
  const key = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get("x-goog-api-key");
  const tenant = tenants.get(key);
  if (!tenant) return fail(403);
  const body = JSON.parse(init.body);
  if (/:(?:batchEmbedContents|embedContent)$/.test(url.pathname)) {
    const inputs = (body.requests ?? [body]).map(({ content }) => content.parts[0].text);
    if (inputs.some((text) => /quota-test/.test(text))) return fail(429);
    if (inputs.some((text) => /outage-test/.test(text))) return fail(503);
    if (inputs.some((text) => text.startsWith("title: none") && topic(text) !== tenant)) return fail(403);
    const vectors = inputs.map((text) => {
      const position = topic(text) === "Amber" ? 0 : topic(text) === "Cobalt" ? 1 : 2;
      return { values: Array.from({ length: 768 }, (_, i) => i === position ? 1 : 0) };
    });
    return Response.json(body.requests ? { embeddings: vectors } : { embedding: vectors[0] });
  }
  if (url.pathname.endsWith(":generateContent")) {
    const inputText = body.contents[0].parts[0].text;
    if (inputText === "Reply with OK.") return textReply("OK");
    const { sources } = JSON.parse(inputText);
    if (sources.length !== 1 || topic(sources[0].passage) !== tenant) return fail(403);
    const { number, passage } = sources[0];
    return textReply(JSON.stringify({ supported: [{ text: passage, references: [{ source: number, quote: passage }] }], missing: [] }));
  }
  return fail(400);
};
