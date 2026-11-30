import type { EmbeddingModel, LanguageModel } from "ai";
import { config } from "./config";

export const demoEmbeddingId = "demo-keywords-v1";
export const fixedByokEmbedding = "gemini-embedding-2";

interface GenerativeProvider {
  id: string;
  generationModel: string;
  embeddingModel: string;
  language: LanguageModel;
  vector: EmbeddingModel;
}

export type Runtime = { kind: "demo" } | { kind: "generative"; provider: GenerativeProvider };
export const demoRuntime: Runtime = { kind: "demo" };

export async function googleRuntime(key: string, generationModel: string, embeddingModel: string): Promise<Runtime> {
  const { createGoogleGenerativeAI } = await import("@ai-sdk/google");
  const google = createGoogleGenerativeAI({ apiKey: key });
  return { kind: "generative", provider: {
    id: "google", generationModel, embeddingModel,
    language: google(generationModel), vector: google.embedding(embeddingModel),
  } };
}

export function configuredEmbeddingModel() {
  return config().AI_MODE === "byok" ? fixedByokEmbedding : config().GEMINI_EMBEDDING_MODEL;
}

export function vectorSpace(runtime: Runtime) {
  return runtime.kind === "demo" ? demoEmbeddingId :
    `${runtime.provider.id}:${runtime.provider.embeddingModel}:retrieval-v1`;
}
