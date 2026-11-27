import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { Pool, type PoolClient, type PoolConfig } from "pg";
import { config } from "./config";
import { schema } from "./schema";
import { supabaseCA } from "./supabase-ca";

type Params = unknown[];
export interface Query {
  <T>(statement: string, params?: Params): Promise<T[]>;
}

export interface Database {
  query: Query;
  transaction<T>(work: (query: Query) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

function postgresQuery(client: Pool | PoolClient): Query {
  return async <T>(statement: string, params?: Params) => (await client.query(statement, params)).rows as T[];
}

export function postgresConnection(connectionString: string): PoolConfig {
  const url = new URL(connectionString);
  if (!url.hostname.endsWith(".pooler.supabase.com") && !/^db\.[a-z0-9]+\.supabase\.co$/.test(url.hostname)) {
    return { connectionString };
  }
  // URL-level TLS options replace the ssl object in node-postgres.
  for (const option of ["ssl", "sslmode", "sslcert", "sslkey", "sslrootcert"]) url.searchParams.delete(option);
  return { connectionString: url.href, ssl: { ca: supabaseCA, rejectUnauthorized: true } };
}

export async function openDatabase(url?: string, directory = "memory://"): Promise<Database> {
  if (url) {
    const pool = new Pool({ ...postgresConnection(url), max: 3, connectionTimeoutMillis: 5_000 });
    pool.on("error", () => console.error("ContextAI idle database connection failed."));
    const query = postgresQuery(pool);
    const database: Database = {
      query,
      async transaction(work) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const result = await work(postgresQuery(client));
          await client.query("COMMIT");
          return result;
        } catch (error) {
          await client.query("ROLLBACK").catch(() => {});
          throw error;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
    try {
      // Serialize first-start schema changes across serverless instances.
      await database.transaction(async (run) => {
        await run("SELECT pg_advisory_xact_lock(719420026)");
        await run(schema);
      });
      return database;
    } catch (error) {
      await pool.end();
      throw error;
    }
  }

  const [{ PGlite }, { vector }] = await Promise.all([
    import("@electric-sql/pglite"),
    import("@electric-sql/pglite-pgvector"),
  ]);
  const path = directory === "memory://" ? directory : resolve(/* turbopackIgnore: true */ directory);
  if (path !== "memory://") await mkdir(/* turbopackIgnore: true */ dirname(path), { recursive: true });
  const engine = await PGlite.create(path, { extensions: { vector } });
  await engine.exec(schema);
  return {
    query: async <T>(statement: string, params?: Params) => (await engine.query<T>(statement, params)).rows,
    transaction: (work) => engine.transaction((tx) => work(
      async <T>(statement: string, params?: Params) => (await tx.query<T>(statement, params)).rows,
    )),
    close: () => engine.close(),
  };
}

const processState = globalThis as typeof globalThis & { contextDatabase?: Promise<Database> };

export function database(): Promise<Database> {
  const env = config();
  processState.contextDatabase ??= openDatabase(env.DATABASE_URL, env.DATA_DIRECTORY).catch((error) => {
    processState.contextDatabase = undefined;
    throw error;
  });
  return processState.contextDatabase;
}
