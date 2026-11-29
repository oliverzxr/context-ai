import { randomBytes } from "node:crypto";
import type { WorkspaceAccount } from "@/lib/contracts";
import type { Database, Query } from "./db";
import { AppError } from "./errors";

const readProfile = 'workspace_name AS "workspaceName", workspace_mark AS "workspaceMark", onboarding_hidden AS "onboardingHidden"';
type Profile = Omit<WorkspaceAccount, "email">;

export function privateWorkspace(db: Database, user: string) {
  return db.transaction(async (query) => {
    await query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [user]);
    if ((await query("SELECT 1 FROM contextai.pending_account_deletions WHERE user_id = $1", [user])).length) {
      throw new AppError(409, "account_deleting", "Account deletion is pending. Return to your account settings to retry.");
    }
    const [existing] = await query<{ id: string }>("SELECT id FROM contextai.workspaces WHERE owner_user_id = $1", [user]);
    if (existing) return existing.id;
    const id = randomBytes(32).toString("hex");
    await query("INSERT INTO contextai.workspaces (id, owner_user_id) VALUES ($1, $2)", [id, user]);
    return id;
  });
}

export async function accountProfile(query: Query, workspace: string) {
  const [profile] = await query<Profile>(`SELECT ${readProfile} FROM contextai.workspaces WHERE id = $1`, [workspace]);
  return profile;
}

export async function updateAccountProfile(query: Query, workspace: string, update: Partial<Profile>) {
  const [profile] = await query<Profile>(`UPDATE contextai.workspaces
    SET workspace_name = coalesce($2, workspace_name), onboarding_hidden = coalesce($3, onboarding_hidden),
      workspace_mark = coalesce($4, workspace_mark)
    WHERE id = $1 RETURNING ${readProfile}`, [workspace, update.workspaceName, update.onboardingHidden, update.workspaceMark]);
  return profile;
}

export async function purgeAccountData(db: Database, user: string) {
  await db.transaction(async (query) => {
    await query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [user]);
    await query("INSERT INTO contextai.pending_account_deletions (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [user]);
    const [removed] = await query<{ id: string }>("DELETE FROM contextai.workspaces WHERE owner_user_id = $1 RETURNING id", [user]);
    if (removed) await query("DELETE FROM contextai.rate_limits WHERE right(bucket, 65) = ':' || $1", [removed.id]);
  });
}
