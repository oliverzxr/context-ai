import { afterEach, describe, expect, it, vi } from "vitest";
import { authConfig, config, matchesAccountOrigin, pilotCountryAllowed } from "@/server/config";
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

it("opts hosted accounts in only for the canonical HTTPS origin and its dedicated database", () => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("CONTEXTAI_AUTH_ENABLED", "true");
  vi.stubEnv("CONTEXTAI_HOSTED_AUTH", "false");
  vi.stubEnv("CONTEXTAI_AUTH_ORIGIN", "https://beta.example.com");
  vi.stubEnv("SUPABASE_URL", "https://fixture.supabase.co");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "fixture-publishable-key");
  vi.stubEnv("SUPABASE_SECRET_KEY", "fixture-admin-key-only");
  vi.stubEnv("CONTEXTAI_ACCOUNT_BYOK", "true");
  vi.stubEnv("CONTEXTAI_KEY_ENCRYPTION_KEY", Buffer.alloc(32, 1).toString("base64url"));
  vi.stubEnv("CONTEXTAI_AUTH_EMAILS_PER_HOUR", "4");
  vi.stubEnv("CONTEXTAI_AUTH_EMAILS_PER_DAY", "20");
  vi.stubEnv("DATABASE_URL", "postgresql://postgres.fixture@aws-0-us-east-1.pooler.supabase.com:6543/postgres");
  expect(authConfig()).toBeNull();
  vi.stubEnv("CONTEXTAI_HOSTED_AUTH", "true");
  const env = authConfig()!;
  expect(env).toMatchObject({ hosted: true, secure: true, byok: true });
  expect(config()).toMatchObject({ AI_MODE: "demo", PUBLIC_DEMO: "true" });
  const headers = new Headers({ host: "beta.example.com", "x-forwarded-proto": "https", "x-vercel-ip-country": "BR" });
  expect(matchesAccountOrigin(env, headers)).toBe(true);
  expect(pilotCountryAllowed(env, headers)).toBe(true);
  headers.set("origin", "https://elsewhere.example.com");
  expect(matchesAccountOrigin(env, headers)).toBe(false);
  headers.delete("origin");
  headers.set("x-forwarded-proto", "http");
  expect(matchesAccountOrigin(env, headers)).toBe(false);
  headers.set("x-vercel-ip-country", "GB");
  expect(pilotCountryAllowed(env, headers)).toBe(false);
  vi.stubEnv("CONTEXTAI_AUTH_ORIGIN", "http://beta.example.com");
  expect(authConfig()).toBeNull();
  vi.stubEnv("CONTEXTAI_AUTH_ORIGIN", "https://beta.example.com");
  vi.stubEnv("DATABASE_URL", "postgresql://postgres.other@aws-0-us-east-1.pooler.supabase.com:6543/postgres");
  expect(authConfig()).toBeNull();
});
