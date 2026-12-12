import type { AccountConfig } from "./config";
import { database, type Query } from "./db";

export async function hostedSignupAvailable(query: Query) {
  const [gate] = await query<{ open: boolean }>(`
    SELECT enabled AND accounts < account_limit AND EXISTS (
      SELECT 1 FROM pg_constraint WHERE conrelid = 'contextai.workspaces'::regclass
        AND confrelid = 'auth.users'::regclass AND conname = 'workspaces_auth_owner'
        AND contype = 'f' AND confdeltype = 'c' AND convalidated
    ) AND (
      SELECT count(*) = 2 FROM pg_trigger
      WHERE tgrelid = 'auth.users'::regclass AND NOT tgisinternal
        AND tgenabled IN ('O', 'A') AND tgname IN ('contextai_signup_insert', 'contextai_signup_delete')
        AND tgfoid = 'contextai.enforce_signup_gate()'::regprocedure
    ) AS open FROM contextai.signup_gate WHERE singleton
  `);
  return gate?.open === true;
}

export async function signupAvailable(env: AccountConfig) {
  if (!env.hosted) return process.env.CONTEXTAI_SIGNUP_ENABLED !== "false";
  // A missing migration or database outage closes enrollment without hiding sign-in.
  return database().then(({ query }) => hostedSignupAvailable(query)).catch(() => false);
}
