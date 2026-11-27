import { afterEach, describe, expect, it, vi } from "vitest";
import { config } from "@/server/config";
import { postgresConnection } from "@/server/db";

afterEach(() => vi.unstubAllEnvs());

describe("hosting guardrails", () => {
  it("requires a database and enables public limits on the hosted runtime", () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("PUBLIC_DEMO", "false");
    vi.stubEnv("AI_MODE", "demo");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("POSTGRES_URL", "");
    expect(() => config()).toThrow("Hosted ContextAI requires DATABASE_URL.");
    vi.stubEnv("POSTGRES_URL", "postgresql://example.invalid/postgres?sslmode=require");
    const env = config();
    expect(env.PUBLIC_DEMO).toBe("true");
    expect(new URL(env.DATABASE_URL!).searchParams.get("sslmode")).toBe("verify-full");
  });

  it("keeps demo available when the local key field is blank", () => {
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("AI_MODE", "demo");
    vi.stubEnv("PUBLIC_DEMO", "false");
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "");
    expect(config().AI_MODE).toBe("demo");
    expect(config().GOOGLE_GENERATIVE_AI_API_KEY).toBeUndefined();
  });

  it("verifies Supabase with its vendor CA and retains ordinary connection URLs", () => {
    const supabaseUrl = "postgresql://aws-0-us-east-1.pooler.supabase.com:6543/postgres?sslmode=no-verify";
    expect(postgresConnection(supabaseUrl)).toMatchObject({
      connectionString: supabaseUrl.split("?")[0],
      ssl: { ca: expect.stringContaining("BEGIN CERTIFICATE"), rejectUnauthorized: true },
    });
    const localUrl = "postgresql://localhost:5432/contextai";
    expect(postgresConnection(localUrl)).toEqual({ connectionString: localUrl });
  });
});
