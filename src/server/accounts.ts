import { randomBytes } from "node:crypto";
import type { OnboardingStep, WorkspaceAccount } from "@/lib/contracts";
import type { Database, Query } from "./db";
import { AppError } from "./errors";

const readProfile = `workspace_name AS "workspaceName", workspace_mark AS "workspaceMark", onboarding_hidden AS "onboardingHidden",
  onboarding_steps AS "onboardingSteps"`;
type Profile = Omit<WorkspaceAccount, "email">;

export async function privateWorkspace(db: Database, user: string) {
  const [profile] = await db.query<{ id: string | null; deleting: boolean }>(`
    SELECT (SELECT id FROM contextai.workspaces WHERE owner_user_id = $1) AS id,
      EXISTS (SELECT 1 FROM contextai.pending_account_deletions WHERE user_id = $1) AS deleting`, [user]);
  if (profile.deleting) throw new AppError(409, "account_deleting", "Account deletion is pending. Return to your account settings to retry.");
  if (profile.id) return profile.id;
  return db.transaction(async (query) => {
    await query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [user]);
    if ((await query("SELECT 1 FROM contextai.pending_account_deletions WHERE user_id = $1", [user])).length) {
      throw new AppError(409, "account_deleting", "Account deletion is pending. Return to your account settings to retry.");
    }
    const [existing] = await query<{ id: string }>("SELECT id FROM contextai.workspaces WHERE owner_user_id = $1", [user]);
    if (existing) return existing.id;
    const id = randomBytes(32).toString("hex");
    await query("INSERT INTO contextai.workspaces (id, owner_user_id, workspace_mark) VALUES ($1, $2, 'initials')", [id, user]);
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
      workspace_mark = coalesce($4, workspace_mark),
      onboarding_steps = CASE WHEN $2::text IS NOT NULL AND NOT 'workspace' = ANY(onboarding_steps)
        THEN array_append(onboarding_steps, 'workspace') ELSE onboarding_steps END
    WHERE id = $1 RETURNING ${readProfile}`, [workspace, update.workspaceName, update.onboardingHidden, update.workspaceMark]);
  return profile;
}

export async function completeOnboardingStep(query: Query, workspace: string, step: OnboardingStep) {
  await query(`UPDATE contextai.workspaces SET onboarding_steps = array_append(onboarding_steps, $2)
    WHERE id = $1 AND NOT $2 = ANY(onboarding_steps)`, [workspace, step]);
}

export async function purgeAccountData(db: Database, user: string) {
  await db.transaction(async (query) => {
    await query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [user]);
    await query("INSERT INTO contextai.pending_account_deletions (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [user]);
    await query("DELETE FROM contextai.auth_recovery WHERE owner_user_id = $1", [user]);
    const [removed] = await query<{ id: string }>("DELETE FROM contextai.workspaces WHERE owner_user_id = $1 RETURNING id", [user]);
    if (removed) await query("DELETE FROM contextai.rate_limits WHERE right(bucket, 65) = ':' || $1", [removed.id]);
  });
}
