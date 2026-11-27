import { z } from "zod";

const optionalSecret = z.preprocess((value) => value === "" ? undefined : value, z.string().min(1).optional());
const envSchema = z.object({
  AI_MODE: z.enum(["demo", "gemini", "gateway"]).default("demo"),
  DATABASE_URL: z.preprocess((value) => value === "" ? undefined : value, z.url().optional()),
  POSTGRES_URL: z.preprocess((value) => value === "" ? undefined : value, z.url().optional()),
  DATA_DIRECTORY: z.string().default(".data/contextai"),
  GOOGLE_GENERATIVE_AI_API_KEY: optionalSecret,
  AI_GATEWAY_API_KEY: optionalSecret,
  GEMINI_CHAT_MODEL: z.string().default("gemini-3.1-flash-lite"),
  GATEWAY_CHAT_MODEL: z.string().default("google/gemini-3.1-flash-lite"),
  GEMINI_EMBEDDING_MODEL: z.string().default("gemini-embedding-2"),
  PUBLIC_DEMO: z.enum(["true", "false"]).default("false"),
});

export function config() {
  const result = envSchema.safeParse(process.env);
  if (!result.success) throw new Error("Invalid ContextAI environment configuration.");
  const env = result.data;
  const connection = env.DATABASE_URL ?? env.POSTGRES_URL;
  const url = connection ? new URL(connection) : undefined;
  if (url && !["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("ContextAI requires a PostgreSQL connection URL.");
  }
  const hosted = process.env.VERCEL === "1";
  const publicDemo = hosted ? "true" : env.PUBLIC_DEMO;
  if (url && hosted) url.searchParams.set("sslmode", "verify-full");
  if (publicDemo === "true" && !url) {
    throw new Error("Hosted ContextAI requires DATABASE_URL.");
  }
  if (env.AI_MODE !== "demo" && !env.GOOGLE_GENERATIVE_AI_API_KEY) {
    throw new Error("Real embeddings require GOOGLE_GENERATIVE_AI_API_KEY.");
  }
  if (env.AI_MODE === "gateway" && !env.AI_GATEWAY_API_KEY && !process.env.VERCEL) {
    throw new Error("Gateway mode requires AI_GATEWAY_API_KEY or Vercel OIDC.");
  }
  return { ...env, DATABASE_URL: url?.href, PUBLIC_DEMO: publicDemo };
}

export const LIMITS = {
  uploadBytes: 2 * 1024 * 1024,
  pages: 25,
  characters: 24_000,
  chunks: 48,
  documents: 10,
  conversations: 50,
  messages: 60,
  messageLength: 1_500,
  instructions: 1_200,
  outputTokens: 500,
  dimensions: 768,
};
