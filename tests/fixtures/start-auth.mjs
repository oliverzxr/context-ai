import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

// Test-only stand-in for the Supabase Auth HTTP boundary. No real mail or keys.
const key = "fixture-publishable-key-for-integration-tests";
const admin = "fixture-admin-key-for-integration-tests";
const users = new Map();
const access = new Map();
const refresh = new Map();

function member(user) {
  return { id: user.id, email: user.email, email_confirmed_at: user.confirmed ? new Date().toISOString() : undefined,
    aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: user.metadata ?? {}, created_at: user.created };
}

function session(user) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = [Buffer.from('{"alg":"HS256"}').toString("base64url"),
    Buffer.from(JSON.stringify({ sub: user.id, exp, jti: randomUUID() })).toString("base64url"), "fixture"].join(".");
  const refreshToken = randomUUID();
  access.set(token, user);
  refresh.set(refreshToken, user);
  return { access_token: token, refresh_token: refreshToken, expires_in: 3600, token_type: "bearer", user: member(user) };
}

async function route(req, res) {
  const url = new URL(req.url, "http://localhost");
  const path = url.pathname.replace(/^\/auth\/v1/, "");
  const data = [];
  for await (const chunk of req) data.push(chunk);
  const body = data.length ? JSON.parse(Buffer.concat(data).toString()) : {};
  const send = (status, value) => {
    res.writeHead(status, { "Content-Type": "application/json", "X-Supabase-Api-Version": "2024-01-01" });
    res.end(JSON.stringify(value));
  };
  const fail = (status, code) => send(status, { code, message: code });
  const user = users.get(body.email);
  const token = req.headers.authorization?.replace(/^Bearer /, "");
  const principal = access.get(token);
  if (path === "/signup" && req.method === "POST") {
    if (user) return send(200, member(user));
    const pending = { id: randomUUID(), email: body.email, password: body.password, confirmed: false, created: new Date().toISOString(), code: "123456" };
    users.set(body.email, pending);
    return send(200, member(pending));
  }
  if (path === "/verify" && req.method === "POST") {
    const property = body.type === "recovery" ? "recovery" : "code";
    if (!user || user[property] !== body.token) return fail(403, "otp_expired");
    delete user[property];
    user.confirmed = true;
    return send(200, session(user));
  }
  if (path === "/token" && req.method === "POST") {
    if (url.searchParams.get("grant_type") === "refresh_token") {
      const refreshing = refresh.get(body.refresh_token);
      return refreshing ? send(200, session(refreshing)) : fail(400, "refresh_token_not_found");
    }
    if (!user || user.password !== body.password) return fail(400, "invalid_credentials");
    return user.confirmed ? send(200, session(user)) : fail(400, "email_not_confirmed");
  }
  if (path === "/recover" && req.method === "POST") {
    if (user) user.recovery = "654321";
    return send(200, {});
  }
  if (path === "/resend" && req.method === "POST") {
    if (user && !user.confirmed) user.code = "123456";
    return send(200, {});
  }
  if (path === "/user" && principal) {
    if (req.method === "PUT") {
      if (body.password) {
        if (body.current_password && body.current_password !== principal.password) return fail(400, "invalid_credentials");
        if (body.password === principal.password) return fail(422, "same_password");
        if (body.password === "WeakFixturePassphrase2026") return fail(422, "weak_password");
        principal.password = body.password;
      }
      if (body.data) principal.metadata = { ...principal.metadata, ...body.data };
    }
    return send(200, member(principal));
  }
  if (path === "/logout" && req.method === "POST") {
    for (const [candidate, owner] of access) {
      if (candidate === token || (url.searchParams.get("scope") === "global" && owner === principal)) access.delete(candidate);
    }
    if (url.searchParams.get("scope") === "global") {
      for (const [candidate, owner] of refresh) if (owner === principal) refresh.delete(candidate);
    }
    return send(200, {});
  }
  if (path.startsWith("/admin/users/") && req.headers.apikey === admin) {
    const owner = [...users.values()].find((record) => record.id === path.split("/").at(-1));
    if (!owner) return fail(404, "user_not_found");
    if (req.method === "GET") return send(200, member(owner));
    if (req.method !== "DELETE") return fail(405, "unexpected_method");
    users.delete(owner.email);
    for (const [candidate, value] of access) if (value === owner) access.delete(candidate);
    for (const [candidate, value] of refresh) if (value === owner) refresh.delete(candidate);
    return send(200, {});
  }
  return fail(401, "session_not_found");
}

const auth = createServer((req, res) => {
  void route(req, res).catch(() => { res.statusCode = 500; res.end(); });
});
auth.listen(3212, "localhost");
await once(auth, "listening");
const provider = process.env.CONTEXT_TEST_LIVE_GEMINI === "true" ? [] :
  ["--import", new URL("./gemini-provider.mjs", import.meta.url).href];
function startApp(port, signup) {
  return spawn(process.execPath, [...provider, "node_modules/next/dist/bin/next", "start", "--hostname", "localhost", "--port", String(port)], {
    env: { ...process.env, CONTEXTAI_AUTH_ENABLED: "true", CONTEXTAI_ACCOUNT_BYOK: "true", CONTEXTAI_SIGNUP_ENABLED: String(signup),
      CONTEXTAI_AUTH_EMAILS_PER_HOUR: signup ? "96" : "2", CONTEXTAI_AUTH_EMAILS_PER_DAY: signup ? "2304" : "4",
      CONTEXTAI_PRIVATE_WEB_PREVIEW: "true",
      CONTEXTAI_KEY_ENCRYPTION_KEY: Buffer.alloc(32, 8).toString("base64url"),
      DATABASE_URL: "", POSTGRES_URL: "", DATA_DIRECTORY: "memory://", PUBLIC_DEMO: "false", VERCEL: "",
      AI_MODE: "demo", CONTEXTAI_AUTH_ORIGIN: `http://localhost:${port}`, SUPABASE_URL: "http://localhost:3212",
      SUPABASE_PUBLISHABLE_KEY: key, SUPABASE_SECRET_KEY: admin, GOOGLE_GENERATIVE_AI_API_KEY: "" },
    stdio: "inherit",
  });
}
const apps = [startApp(3211, true)];
if (process.env.CONTEXT_TEST_LIVE_GEMINI !== "true") apps.push(startApp(3213, false));
function close() {
  for (const app of apps) app.kill();
  auth.close();
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, close);
for (const app of apps) app.on("exit", (code) => { close(); process.exitCode = code ?? process.exitCode ?? 0; });
