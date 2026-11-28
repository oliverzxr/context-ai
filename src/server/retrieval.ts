import { LIMITS, config } from "./config";
import type { Citation } from "@/lib/contracts";
import type { Query } from "./db";
import { safePassage } from "./knowledge";

const stop = new Set("the a an to of by and or in for is are be was were with on my our your this that it as if when what why where who how can could do does did have has from which i me you we us about support policy help please would after before any tell need know".split(" "));
const concepts: Record<string, string> = {
  refund: "return", reimbursement: "return", exchange: "return",
  deliver: "shipping", delivery: "shipping", shipment: "shipping", ship: "shipping",
  damaged: "damage", broken: "damage", warranty: "guarantee",
  receipt: "invoice", fee: "cost", price: "cost", stored: "storage",
};

export function keywords(text: string): string[] {
  return [...new Set((text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((word) => word.length > 2 && !stop.has(word))
    .map((word) => {
      const root = word.replace(/(?<=.{3})s$/, "");
      return concepts[root] ?? root;
    }))];
}

export const demoModel = "demo-keywords-v1";

export function demoEmbedding(text: string): number[] {
  const vector = Array<number>(LIMITS.dimensions).fill(0);
  for (const word of keywords(text)) {
    let hash = 2166136261;
    for (const letter of word) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
    vector[(hash >>> 0) % vector.length] += (hash & 16384) ? 1 : -1;
  }
  return vector.some((value) => value !== 0) ? vector : [1, ...vector.slice(1)];
}

export function embeddingModel(): string {
  const env = config();
  return env.AI_MODE === "demo" ? demoModel : `google:${env.GEMINI_EMBEDDING_MODEL}:retrieval-v1`;
}

export async function embeddings(values: string[], kind: "document" | "query", signal?: AbortSignal) {
  const env = config();
  if (env.AI_MODE === "demo") return values.map(demoEmbedding);
  const [{ embed, embedMany }, { google }] = await Promise.all([import("ai"), import("@ai-sdk/google")]);
  const isV2 = env.GEMINI_EMBEDDING_MODEL.startsWith("gemini-embedding-2");
  const inputs = isV2 ? values.map((text) => kind === "query"
    ? `task: question answering | query: ${text}`
    : `title: none | text: ${text}`) : values;
  const deadline = AbortSignal.timeout(15_000);
  const options = {
    model: google.embedding(env.GEMINI_EMBEDDING_MODEL),
    maxRetries: 0,
    abortSignal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    providerOptions: {
      google: {
        outputDimensionality: LIMITS.dimensions,
        ...(!isV2 && { taskType: kind === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT" }),
      },
    },
  };
  const result = inputs.length === 1 ? [(await embed({ ...options, value: inputs[0] })).embedding] :
    (await embedMany({ ...options, values: inputs })).embeddings;
  if (result.length !== values.length || result.some((row) =>
    row.length !== LIMITS.dimensions || row.some((value) => !Number.isFinite(value)))) {
    throw new Error("Unexpected embedding dimensions.");
  }
  return result;
}

export interface Evidence extends Citation {
  score: number;
}

export async function retrieve(query: Query, workspace: string, question: string, signal?: AbortSignal) {
  const mode = config().AI_MODE;
  const model = embeddingModel();
  const [exists] = await query<{ exists: boolean }>(
    "SELECT EXISTS(SELECT 1 FROM contextai.chunks WHERE workspace = $1 AND embedding_model = $2)", [workspace, model]);
  if (!exists.exists) return [];
  const [vector] = await embeddings([question], "query", signal);
  const rows = await query<Evidence>(`
    SELECT c.id, d.name, c.page, c.content AS excerpt,
      (1 - (c.embedding OPERATOR(extensions.<=>) $2::extensions.vector)) AS score
    FROM contextai.chunks c JOIN contextai.documents d
      ON d.workspace = c.workspace AND d.id = c.document
    WHERE c.workspace = $1 AND c.embedding_model = $3
    ORDER BY c.embedding OPERATOR(extensions.<=>) $2::extensions.vector, c.id
    LIMIT 6`, [workspace, JSON.stringify(vector), model]);
  const words = keywords(question);
  return rows.filter((row) => safePassage(row.excerpt) && row.score >= (mode === "demo" ? 0.12 : 0.52) &&
    (mode !== "demo" || keywords(row.excerpt).some((word) => words.includes(word)))).slice(0, 4);
}
