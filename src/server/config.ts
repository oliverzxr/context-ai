import { z } from "zod";

const optionalSecret = z.preprocess((value) => value === "" ? undefined : value, z.string().min(1).optional());
const envSchema = z.object({
  AI_MODE: z.enum(["demo", "gemini", "byok", "gateway"]).default("demo"),
  DATABASE_URL: z.preprocess((value) => value === "" ? undefined : value, z.url().optional()),
  POSTGRES_URL: z.preprocess((value) => value === "" ? undefined : value, z.url().optional()),
  DATA_DIRECTORY: z.string().default(".data/contextai"),
  GOOGLE_GENERATIVE_AI_API_KEY: optionalSecret,
  CONTEXTAI_LOCAL_ACCESS_TOKEN: optionalSecret,
  CONTEXTAI_KEY_ENCRYPTION_KEY: optionalSecret,
  GEMINI_CHAT_MODEL: z.string().default("gemini-3.1-flash-lite"),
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
  const mode = publicDemo === "true" || process.env.CONTEXTAI_AUTH_ENABLED === "true" ? "demo" : env.AI_MODE;
  if (mode === "gateway") throw new Error("ContextAI now uses the Google Gemini API directly.");
  if (mode === "gemini" && !env.GOOGLE_GENERATIVE_AI_API_KEY) {
    throw new Error("Real embeddings require GOOGLE_GENERATIVE_AI_API_KEY.");
  }
  if (mode === "byok" && (!env.CONTEXTAI_LOCAL_ACCESS_TOKEN || env.CONTEXTAI_LOCAL_ACCESS_TOKEN.length < 32 ||
    !/^[A-Za-z0-9_-]{43}$/.test(env.CONTEXTAI_KEY_ENCRYPTION_KEY ?? ""))) {
    throw new Error("BYOK requires a local access token and an independent 32-byte encryption key.");
  }
  return { ...env, AI_MODE: mode, DATABASE_URL: url?.href, PUBLIC_DEMO: publicDemo };
}

const authEnv = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
  SUPABASE_SECRET_KEY: z.string().min(20),
  CONTEXTAI_AUTH_ORIGIN: z.url(),
  CONTEXTAI_AUTH_EMAIL_COOLDOWN_SECONDS: z.coerce.number().int().min(60).max(900).default(60),
});

export function authConfig() {
  if (process.env.CONTEXTAI_AUTH_ENABLED !== "true" || process.env.VERCEL === "1") return null;
  const result = authEnv.safeParse(process.env);
  if (!result.success) return null;
  const auth = result.data;
  const origin = new URL(auth.CONTEXTAI_AUTH_ORIGIN);
  for (const url of [origin, new URL(auth.SUPABASE_URL)]) {
    if (url.protocol !== "https:" && (url.protocol !== "http:" ||
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) {
      return null;
    }
  }
  const env = config();
  if (origin.origin !== auth.CONTEXTAI_AUTH_ORIGIN || !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname) ||
    (origin.protocol === "https:" && !env.DATABASE_URL)) return null;
  const byok = process.env.CONTEXTAI_ACCOUNT_BYOK === "true";
  return { ...auth, byok: byok && /^[A-Za-z0-9_-]{43}$/.test(env.CONTEXTAI_KEY_ENCRYPTION_KEY ?? ""),
    origin: origin.origin, secure: origin.protocol === "https:" };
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
