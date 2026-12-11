import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import { expect, it } from "vitest";
import type { Query } from "@/server/db";
import { hostedSignupAvailable } from "@/server/signup";

const migration = readFileSync(new URL("../../scripts/sql/public-beta-signup.sql", import.meta.url), "utf8");
const native = process.env.CONTEXT_SIGNUP_TEST_DATABASE_URL;

it("enforces pause and capacity at Auth insertion, including concurrent signups and rollback", async () => {
  if (native && !["localhost", "127.0.0.1", "[::1]"].includes(new URL(native).hostname)) {
    throw new Error("The signup test requires a disposable loopback database.");
  }
  const pool = native ? new Pool({ connectionString: native, max: 8 }) : null;
  const pglite = pool ? null : new PGlite();
  const query: Query = async <T>(sql: string, params?: unknown[]) => pool
    ? (await pool.query(sql, params)).rows as T[]
    : (await pglite!.query<T>(sql, params)).rows;
  const script = async (sql: string) => pool ? pool.query(sql) : pglite!.exec(sql);
  try {
    await script(`
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY);
      CREATE SCHEMA contextai;
      CREATE TABLE contextai.workspaces (id text PRIMARY KEY, owner_user_id uuid);
      DO $roles$
      DECLARE name text;
      BEGIN
        FOREACH name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = name) THEN
            EXECUTE format('CREATE ROLE %I', name);
          END IF;
        END LOOP;
      END;
      $roles$;
    `);
    const existing = randomUUID();
    await query("INSERT INTO auth.users VALUES ($1)", [existing]);
    await query("INSERT INTO contextai.workspaces VALUES ('existing', $1), ('demo', NULL)", [existing]);
    await script(migration);
    expect(await hostedSignupAvailable(query)).toBe(false);
    await expect(query("INSERT INTO auth.users VALUES ($1)", [randomUUID()])).rejects.toThrow("enrollment is unavailable");

    await query("UPDATE contextai.signup_gate SET enabled = true, account_limit = 3");
    expect(await hostedSignupAvailable(query)).toBe(true);
    const attempted = await Promise.allSettled(Array.from({ length: 8 }, () =>
      query("INSERT INTO auth.users VALUES ($1) RETURNING id", [randomUUID()])));
    expect(attempted.filter(({ status }) => status === "fulfilled")).toHaveLength(2);
    expect(await query("SELECT accounts FROM contextai.signup_gate")).toEqual([{ accounts: 3 }]);
    expect(await hostedSignupAvailable(query)).toBe(false);
    expect(await query("SELECT has_table_privilege('authenticated', 'contextai.signup_gate', 'UPDATE') AS allowed"))
      .toEqual([{ allowed: false }]);

    await query("DELETE FROM auth.users WHERE id = $1", [existing]);
    expect(await query("SELECT id FROM contextai.workspaces")).toEqual([{ id: "demo" }]);
    await expect(query("INSERT INTO contextai.workspaces VALUES ('stale-request', $1)", [existing]))
      .rejects.toThrow("workspaces_auth_owner");
    expect(await hostedSignupAvailable(query)).toBe(true);
    await script("BEGIN; INSERT INTO auth.users VALUES (gen_random_uuid()); ROLLBACK;");
    expect(await query("SELECT accounts FROM contextai.signup_gate")).toEqual([{ accounts: 2 }]);
    await script(migration);
    expect(await hostedSignupAvailable(query)).toBe(true);
    await query("ALTER TABLE auth.users DISABLE TRIGGER contextai_signup_insert");
    expect(await hostedSignupAvailable(query)).toBe(false);
  } finally {
    if (pool) await pool.end();
    else await pglite!.close();
  }
});
