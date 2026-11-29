import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const origin = "http://localhost:3220";
const buildDirectory = ".data/staging-build";
const sourceStamp = join(buildDirectory, "contextai-source.sha256");
const names = ["STAGING_SUPABASE_URL", "STAGING_SUPABASE_PUBLISHABLE_KEY", "STAGING_SUPABASE_SECRET_KEY", "STAGING_DATABASE_URL"];
const environment = {
  ...process.env,
  CONTEXTAI_STAGING: "true",
  CONTEXTAI_ACCOUNT_BYOK: "false",
  CONTEXTAI_PRIVATE_WEB_PREVIEW: "false",
  CONTEXTAI_KEY_ENCRYPTION_KEY: "",
  CONTEXTAI_LOCAL_ACCESS_TOKEN: "",
  GOOGLE_GENERATIVE_AI_API_KEY: "",
  CONTEXTAI_WEB_DEMO_ENABLED: "false",
  AI_MODE: "demo",
  PUBLIC_DEMO: "false",
  VERCEL: "",
  DATABASE_URL: "",
  POSTGRES_URL: "",
};

function stagingEnvironment() {
  const missing = names.filter((name) => !process.env[name]?.trim());
  if (missing.length) throw new Error(`Fill in .env.local: ${missing.join(", ")}.`);

  const site = URL.parse(process.env.STAGING_SUPABASE_URL);
  const project = site && /^([a-z0-9]+)\.supabase\.co$/.exec(site.hostname)?.[1];
  if (!project || site.protocol !== "https:" || site.pathname !== "/" || site.port ||
    site.username || site.password || site.search || site.hash) {
    throw new Error("STAGING_SUPABASE_URL must be the HTTPS project URL from the Supabase dashboard.");
  }
  const publishable = process.env.STAGING_SUPABASE_PUBLISHABLE_KEY.trim();
  const secret = process.env.STAGING_SUPABASE_SECRET_KEY.trim();
  if (!/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(publishable) || !/^sb_secret_[A-Za-z0-9_-]{10,}$/.test(secret)) {
    throw new Error("Use the publishable and secret keys from the staging project's API Keys page.");
  }
  const db = URL.parse(process.env.STAGING_DATABASE_URL);
  if (!db || !["postgresql:", "postgres:"].includes(db.protocol) || !db.hostname.endsWith(".pooler.supabase.com") ||
    db.port !== "6543" || db.pathname !== "/postgres" || db.username !== `postgres.${project}` ||
    !db.password || db.password === "[YOUR-PASSWORD]" || db.hash) {
    throw new Error("STAGING_DATABASE_URL must be the transaction pooler URI (port 6543) for the same Supabase project.");
  }
  db.searchParams.set("sslmode", "verify-full");
  const byok = process.env.STAGING_ACCOUNT_BYOK === "true";
  const preview = process.env.STAGING_WEB_PREVIEW === "true";
  const encryption = process.env.STAGING_KEY_ENCRYPTION_KEY ?? "";
  if (byok && !/^[A-Za-z0-9_-]{43}$/.test(encryption)) {
    throw new Error("Set an independent STAGING_KEY_ENCRYPTION_KEY before enabling staging BYOK.");
  }
  if (preview && !byok) throw new Error("The staging web preview requires authenticated BYOK.");

  return {
    ...environment,
    SUPABASE_URL: site.origin,
    SUPABASE_PUBLISHABLE_KEY: publishable,
    SUPABASE_SECRET_KEY: secret,
    DATABASE_URL: db.href,
    CONTEXTAI_AUTH_ENABLED: "true",
    CONTEXTAI_AUTH_ORIGIN: origin,
    CONTEXTAI_ACCOUNT_BYOK: String(byok),
    CONTEXTAI_PRIVATE_WEB_PREVIEW: String(preview),
    CONTEXTAI_KEY_ENCRYPTION_KEY: byok ? encryption : "",
    GEMINI_EMBEDDING_MODEL: "gemini-embedding-2",
  };
}

function sourceFingerprint() {
  const hash = createHash("sha256");
  function add(path) {
    hash.update(path).update("\0").update(readFileSync(path)).update("\0");
  }
  for (const base of ["src", "public"]) {
    const entries = readdirSync(base, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).sort();
    for (const path of entries) add(path);
  }
  for (const path of ["next.config.ts", "tsconfig.json", "tsconfig.staging.json", "package.json", "package-lock.json", "scripts/start-staging.mjs"]) add(path);
  return hash.digest("hex");
}

function runNext(args, env, onBuilt) {
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", ...args], { env, stdio: "inherit" });
  server.on("error", () => { console.error("Could not run Next.js for local staging."); process.exitCode = 1; });
  server.on("exit", (code) => {
    process.exitCode = code ?? 1;
    if (code === 0 && onBuilt) {
      try { onBuilt(); }
      catch { console.error("Could not stamp the staging build. Run the staging build again."); process.exitCode = 1; }
    }
  });
}

try {
  if (process.argv.includes("--build")) {
    const fingerprint = sourceFingerprint();
    runNext(["build"], { ...environment, CONTEXTAI_AUTH_ENABLED: "false" }, () => {
      if (sourceFingerprint() !== fingerprint) throw new Error("Source changed during the build.");
      writeFileSync(sourceStamp, fingerprint);
    });
  } else if (process.argv.includes("--check")) {
    const env = stagingEnvironment();
    console.log(`Staging configuration valid. BYOK: ${env.CONTEXTAI_ACCOUNT_BYOK}. Owner-only web preview: ${env.CONTEXTAI_PRIVATE_WEB_PREVIEW}.`);
  } else {
    const env = stagingEnvironment();
    if (!existsSync(join(buildDirectory, "BUILD_ID")) || !existsSync(sourceStamp) ||
        readFileSync(sourceStamp, "utf8") !== sourceFingerprint()) {
      throw new Error("The staging build is missing or outdated. Run npm run start:staging -- --build first.");
    }
    runNext(["start", "--hostname", "localhost", "--port", "3220"], env);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "Staging configuration could not be loaded.");
  process.exitCode = 1;
}
