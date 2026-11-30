import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import type { Session } from "@supabase/supabase-js";
import type { Database, Query } from "./db";
import { AppError } from "./errors";

export const recoveryLifetime = 300;
type RecoverySession = Pick<Session, "access_token" | "refresh_token">;
type Grant = { ownerUserId: string; sealed: string };
const expired = () => new AppError(401, "auth_recovery_expired", "Verify a new recovery code to continue.");
const hashProof = (proof: string) => createHash("sha256").update(proof).digest("hex");
const key = (secret: string) => createHmac("sha256", secret).update("ContextAI password recovery v1").digest();

export async function grantRecovery(db: Database, session: RecoverySession & { user: { id: string } }, secret: string) {
  const proof = randomBytes(32).toString("base64url");
  const hash = hashProof(proof);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(secret), iv).setAAD(Buffer.from(hash));
  const { access_token, refresh_token } = session;
  const encrypted = Buffer.concat([cipher.update(JSON.stringify({ access_token, refresh_token })), cipher.final()]);
  const sealed = [iv, cipher.getAuthTag(), encrypted].map((value) => value.toString("base64url")).join(".");
  await db.transaction(async (query) => {
    await query("DELETE FROM contextai.auth_recovery WHERE expires_at <= now()");
    await query(`INSERT INTO contextai.auth_recovery (proof_hash, owner_user_id, sealed_session, expires_at)
      VALUES ($1, $2, $3, now() + $4 * interval '1 second')
      ON CONFLICT (owner_user_id) DO UPDATE
      SET proof_hash = EXCLUDED.proof_hash, sealed_session = EXCLUDED.sealed_session, expires_at = EXCLUDED.expires_at`,
    [hash, session.user.id, sealed, recoveryLifetime]);
  });
  return proof;
}

export async function completeRecovery(db: Database, proof: string, secret: string,
  update: (query: Query, session: RecoverySession, owner: string) => Promise<AppError | undefined>) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(proof)) throw expired();
  const hash = hashProof(proof);
  return db.transaction(async (query) => {
    const [grant] = await query<Grant>(`SELECT owner_user_id AS "ownerUserId", sealed_session AS sealed FROM contextai.auth_recovery
      WHERE proof_hash = $1 AND expires_at > now() FOR UPDATE`, [hash]);
    if (!grant) throw expired();
    let session: RecoverySession;
    try {
      const [iv, tag, encrypted] = grant.sealed.split(".").map((part) => Buffer.from(part, "base64url"));
      const decipher = createDecipheriv("aes-256-gcm", key(secret), iv).setAAD(Buffer.from(hash)).setAuthTag(tag);
      session = JSON.parse(Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8"));
    } catch {
      throw expired();
    }
    const failure = await update(query, session, grant.ownerUserId);
    if (!failure) await query("DELETE FROM contextai.auth_recovery WHERE proof_hash = $1", [hash]);
    return failure;
  });
}
