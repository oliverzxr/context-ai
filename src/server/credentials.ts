import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { AiConnection } from "@/lib/contracts";
import { config } from "./config";
import type { Query } from "./db";
import { AppError } from "./errors";
import { configuredEmbeddingModel, demoEmbeddingId, demoRuntime, fixedByokEmbedding, googleRuntime } from "./provider";

interface StoredCredential {
  encryptedKey: string;
  generationModel: string;
  checkedAt: string;
  keyHint: string | null;
}
const locked = () => new AppError(403, "local_access_required", "Unlock this local workspace before using Gemini.");
const tokenHash = (value: string) => createHash("sha256").update(value).digest();

function proof(workspace: string, token: string) {
  return createHmac("sha256", token).update("ContextAI local workspace: ").update(workspace).digest("hex");
}

export async function unlockWorkspace(query: Query, workspace: string, token: string) {
  const expected = config().CONTEXTAI_LOCAL_ACCESS_TOKEN;
  if (!expected || expected.length < 32) {
    throw new AppError(403, "local_access_not_configured", "Set a strong server-side local access token.");
  }
  if (!timingSafeEqual(tokenHash(token), tokenHash(expected))) throw locked();
  await query("UPDATE contextai.workspaces SET local_access = $2 WHERE id = $1", [workspace, proof(workspace, expected)]);
}

async function isUnlocked(query: Query, workspace: string) {
  const token = config().CONTEXTAI_LOCAL_ACCESS_TOKEN;
  if (!token || token.length < 32) return false;
  const [row] = await query<{ value: string | null }>("SELECT local_access AS value FROM contextai.workspaces WHERE id = $1", [workspace]);
  return row?.value === proof(workspace, token);
}

export async function requireLocalAccess(query: Query, workspace: string) {
  if (!await isUnlocked(query, workspace)) throw locked();
}

function encryptionKey() {
  const key = config().CONTEXTAI_KEY_ENCRYPTION_KEY;
  if (!key || !/^[A-Za-z0-9_-]{43}$/.test(key)) throw new AppError(503, "encryption_unavailable", "Configure the server encryption key.");
  return Buffer.from(key, "base64url");
}

export function encryptCredential(workspace: string, key: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(workspace));
  const ciphertext = Buffer.concat([cipher.update(key, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString("base64url")).join(".");
}

export function decryptCredential(workspace: string, encryptedKey: string) {
  try {
    const [iv, tag, data] = encryptedKey.split(".").map((part) => Buffer.from(part, "base64url"));
    const cipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
    cipher.setAAD(Buffer.from(workspace));
    cipher.setAuthTag(tag);
    return Buffer.concat([cipher.update(data), cipher.final()]).toString("utf8");
  } catch {
    throw new AppError(503, "credential_unreadable", "The saved credential cannot be opened. Replace it using the current server encryption key.");
  }
}

async function credential(query: Query, workspace: string) {
  const [row] = await query<StoredCredential>(`SELECT encrypted_key AS "encryptedKey", generation_model AS "generationModel",
    checked_at AS "checkedAt", key_hint AS "keyHint" FROM contextai.gemini_credentials WHERE workspace = $1`, [workspace]);
  return row;
}

export async function saveCredential(query: Query, workspace: string, key: string, model: string) {
  await query(`INSERT INTO contextai.gemini_credentials (workspace, encrypted_key, generation_model, key_hint)
    VALUES ($1, $2, $3, $4) ON CONFLICT (workspace) DO UPDATE SET encrypted_key = EXCLUDED.encrypted_key,
    generation_model = EXCLUDED.generation_model, key_hint = EXCLUDED.key_hint, checked_at = now()`,
  [workspace, encryptCredential(workspace, key), model, key.length > 8 ? key.slice(-4) : null]);
}

export async function removeCredential(query: Query, workspace: string) {
  await query("DELETE FROM contextai.gemini_credentials WHERE workspace = $1", [workspace]);
}

export async function markConnectionChecked(query: Query, workspace: string, checkedAt: string) {
  await query("UPDATE contextai.gemini_credentials SET checked_at = $2 WHERE workspace = $1", [workspace, checkedAt]);
}

export async function connection(query: Query, workspace: string, accountByok?: boolean): Promise<AiConnection> {
  const env = config();
  if (accountByok !== undefined) {
    const row = accountByok ? await credential(query, workspace) : undefined;
    return { unlocked: true, disabled: !accountByok, keyConfigured: !!row, credentialHint: row?.keyHint ?? null,
      generationModel: row?.generationModel ?? null, embeddingModel: fixedByokEmbedding, checkedAt: row?.checkedAt ?? null };
  }
  if (env.AI_MODE === "demo") return { unlocked: true, keyConfigured: false, generationModel: null, embeddingModel: demoEmbeddingId, checkedAt: null };
  const unlocked = await isUnlocked(query, workspace);
  const row = unlocked && env.AI_MODE === "byok" ? await credential(query, workspace) : undefined;
  return {
    unlocked,
    keyConfigured: unlocked && (env.AI_MODE === "gemini" || !!row),
    generationModel: unlocked ? env.AI_MODE === "gemini" ? env.GEMINI_CHAT_MODEL : row?.generationModel ?? null : null,
    embeddingModel: configuredEmbeddingModel(),
    checkedAt: row?.checkedAt ?? null,
    credentialHint: row?.keyHint ?? null,
  };
}

export async function localCredential(query: Query, workspace: string, privateAccount = false) {
  const env = config();
  if (!privateAccount && env.AI_MODE === "gemini" && env.GOOGLE_GENERATIVE_AI_API_KEY) {
    return { key: env.GOOGLE_GENERATIVE_AI_API_KEY, model: env.GEMINI_CHAT_MODEL };
  }
  const row = await credential(query, workspace);
  if (!row) throw new AppError(409, "credential_required", "Save a Gemini API key in Agent settings.");
  return { key: decryptCredential(workspace, row.encryptedKey), model: row.generationModel };
}

export async function runtimeFor(query: Query, workspace: string, accountByok?: boolean) {
  if (accountByok === false) throw new AppError(403, "account_byok_disabled", "Gemini is unavailable for private workspaces on this instance.");
  if (accountByok === undefined) {
    if (config().AI_MODE === "demo") return demoRuntime;
    await requireLocalAccess(query, workspace);
  }
  const { key, model } = await localCredential(query, workspace, accountByok === true);
  return googleRuntime(key, model, accountByok === true ? fixedByokEmbedding : configuredEmbeddingModel());
}
