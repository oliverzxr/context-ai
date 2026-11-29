import { LIMITS } from "./config";
import { measure } from "./timing";
import type { Citation } from "@/lib/contracts";
import type { Query } from "./db";
import { safePassage } from "./knowledge";
import { AppError } from "./errors";
import { demoEmbeddingId, demoRuntime, vectorSpace, type Runtime } from "./provider";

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

export const demoModel = demoEmbeddingId;

export function demoEmbedding(text: string): number[] {
  const vector = Array<number>(LIMITS.dimensions).fill(0);
  for (const word of keywords(text)) {
    let hash = 2166136261;
    for (const letter of word) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
    vector[(hash >>> 0) % vector.length] += (hash & 16384) ? 1 : -1;
  }
  return vector.some((value) => value !== 0) ? vector : [1, ...vector.slice(1)];
}

export async function embeddings(values: string[], kind: "document" | "query", signal?: AbortSignal, runtime: Runtime = demoRuntime) {
  if (runtime.kind === "demo") return values.map(demoEmbedding);
  const { embed, embedMany } = await import("ai");
  const isV2 = runtime.provider.embeddingModel.startsWith("gemini-embedding-2");
  const inputs = isV2 ? values.map((text) => kind === "query"
    ? `task: question answering | query: ${text}`
    : `title: none | text: ${text}`) : values;
  const deadline = AbortSignal.timeout(15_000);
  const options = {
    model: runtime.provider.vector,
    maxRetries: 0,
    abortSignal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    providerOptions: {
      google: {
        outputDimensionality: LIMITS.dimensions,
        ...(!isV2 && { taskType: kind === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT" }),
      },
    },
  };
  const result = await measure("embedding", async () => inputs.length === 1 ? [(await embed({ ...options, value: inputs[0] })).embedding] :
    (await embedMany({ ...options, values: inputs })).embeddings);
  if (result.length !== values.length || result.some((row) =>
    row.length !== LIMITS.dimensions || row.some((value) => !Number.isFinite(value)))) {
    throw new Error("Unexpected embedding dimensions.");
  }
  return result;
}

export interface Evidence extends Citation {
  score: number;
}

export async function retrieve(query: Query, workspace: string, question: string, signal?: AbortSignal, runtime: Runtime = demoRuntime, examplesOnly = false) {
  const model = vectorSpace(runtime);
  const [{ indexed, incompatible }] = await query<{ indexed: number; incompatible: number }>(`
    SELECT count(*)::int AS indexed, count(*) FILTER (WHERE embedding_model <> $2)::int AS incompatible
    FROM contextai.chunks c JOIN contextai.documents d ON d.workspace = c.workspace AND d.id = c.document
    WHERE c.workspace = $1 AND (NOT $3::boolean OR d.example)`, [workspace, model, examplesOnly]);
  if (incompatible) throw new AppError(409, "reindex_required", "Reindex your documents in Data before querying with a different embedding model.");
  if (!indexed) return [];
  const [vector] = await embeddings([question], "query", signal, runtime);
  const rows = await query<Evidence>(`
    SELECT c.id, d.id AS "documentId", d.name, c.page, c.content AS excerpt,
      (1 - (c.embedding OPERATOR(extensions.<=>) $2::extensions.vector)) AS score
    FROM contextai.chunks c JOIN contextai.documents d
      ON d.workspace = c.workspace AND d.id = c.document
    WHERE c.workspace = $1 AND c.embedding_model = $3 AND (NOT $4::boolean OR d.example)
    ORDER BY c.embedding OPERATOR(extensions.<=>) $2::extensions.vector, c.id
    LIMIT 6`, [workspace, JSON.stringify(vector), model, examplesOnly]);
  const words = keywords(question);
  return rows.filter((row) => safePassage(row.excerpt) && row.score >= (runtime.kind === "demo" ? 0.12 : 0.52) &&
    (runtime.kind !== "demo" || keywords(row.excerpt).some((word) => words.includes(word)))).slice(0, 4);
}
