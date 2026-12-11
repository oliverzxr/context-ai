import { createHmac } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { createClient, type AuthError } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { passwordIssue, otpPattern, passwordMaxBytes } from "@/lib/auth-policy";
import { purgeAccountData } from "./accounts";
import { authCookieOptions } from "./auth-cookies";
import { completeRecovery, grantRecovery, recoveryLifetime } from "./auth-recovery";
import { authConfig, matchesAccountOrigin, pilotCountryAllowed } from "./config";
import { database, type Query } from "./db";
import { AppError } from "./errors";
import { charge } from "./store";
import { signupAvailable } from "./signup";

export async function pageAccountAccess() {
  const env = authConfig();
  const incoming = await headers();
  if (!env || !matchesAccountOrigin(env, incoming)) return { enabled: false, signupOpen: false };
  return { enabled: true, hosted: env.hosted, signupOpen: pilotCountryAllowed(env, incoming) && await signupAvailable(env) };
}

export function requireAuthConfig() {
  const config = authConfig();
  if (!config) throw new AppError(404, "accounts_disabled", "Accounts are unavailable on this instance.");
  return config;
}

export async function accountClient() {
  const env = requireAuthConfig();
  const jar = await cookies();
  return createServerClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    cookieOptions: authCookieOptions(env.secure),
    cookieEncoding: "base64url",
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (entries) => { for (const { name, value, options } of entries) jar.set(name, value, options); },
    },
  });
}

function isolatedClient(admin = false) {
  const env = requireAuthConfig();
  return createClient(env.SUPABASE_URL, admin ? env.SUPABASE_SECRET_KEY : env.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, {
      ...init, signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(8_000)]) : AbortSignal.timeout(8_000),
    }) },
  });
}

export async function verifiedAccount() {
  const { data, error } = await (await accountClient()).auth.getUser();
  if (error && (error.status === 429 || (error.status ?? 0) >= 500)) throw authFailure(error);
  if (!data.user?.email_confirmed_at || !z.uuid().safeParse(data.user.id).success) {
    throw new AppError(401, "account_required", "Sign in with a verified email address to use a private workspace.");
  }
  return data.user;
}

const email = z.email().max(254).trim().toLowerCase();
const password = z.string().min(1).max(passwordMaxBytes).refine((value) => Buffer.byteLength(value) <= passwordMaxBytes);
const newPassword = z.string()
  .refine((value) => passwordIssue(value) !== "tooShort", "Use at least 12 characters.")
  .refine((value) => passwordIssue(value) !== "tooLong", "Choose a shorter password.");
const code = z.string().regex(otpPattern);
export const accountAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("login"), email, password }).strict(),
  z.object({ action: z.literal("signup"), email, password: newPassword, adult: z.literal(true).optional() }).strict(),
  z.object({ action: z.literal("confirm"), email, code }).strict(),
  z.object({ action: z.literal("resend"), email }).strict(),
  z.object({ action: z.literal("recover"), email }).strict(),
  z.object({ action: z.literal("verify_recovery"), email, code }).strict(),
  z.object({ action: z.literal("reset"), password: newPassword }).strict(),
  z.object({ action: z.literal("change_password"), currentPassword: password, password: newPassword }).strict(),
  z.object({ action: z.literal("save_profile"), name: z.string().trim().min(1).max(60) }).strict(),
  z.object({ action: z.literal("logout") }).strict(),
  z.object({ action: z.literal("delete"), password, confirmation: email }).strict(),
]);

function authFailure(error: AuthError, cooldown = 60) {
  if (error.status === 429) return new AppError(429, "auth_rate_limited", "Too many attempts. Please try again later.", cooldown);
  if (!error.status || error.status >= 500) return new AppError(503, "auth_unavailable", "The account service is temporarily unavailable.");
  // Supabase uses otp_expired for wrong, consumed and expired codes.
  if (error.code === "otp_expired") return new AppError(400, "auth_code_unverified", "The code is invalid or expired.");
  if (error.code === "invalid_otp" || error.code === "reauthentication_not_valid") return new AppError(400, "auth_code_invalid", "The code is incorrect.");
  if (error.code === "session_expired" || error.code === "session_not_found" || error.code === "refresh_token_not_found") {
    return new AppError(401, "auth_recovery_expired", "Verify a new recovery code to continue.");
  }
  if (error.code === "email_not_confirmed") return new AppError(403, "auth_email_unverified", "Verify your email before signing in.");
  if (error.code === "email_address_not_authorized") return new AppError(503, "auth_mail_unavailable", "Email delivery is unavailable for this address.");
  if (error.code === "same_password") return new AppError(400, "auth_password_unchanged", "Choose a password different from your current password.");
  if (error.code === "weak_password") return new AppError(400, "auth_password_rejected", "Choose a stronger password.");
  return new AppError(400, "auth_rejected", "Check your email, password or verification code and try again.");
}

const privateRecipient = (email: string, secret: string) => createHmac("sha256", secret).update(email).digest("hex");

async function reserveEmail(query: Query, recipient: string, cooldown: number) {
  const sent = await query(`INSERT INTO contextai.auth_email_cooldowns AS c (recipient_hash, available_at)
    VALUES ($1, now() + $2 * interval '1 second')
    ON CONFLICT (recipient_hash) DO UPDATE SET available_at = EXCLUDED.available_at
    WHERE c.available_at <= now() RETURNING available_at`, [recipient, cooldown]);
  if (sent.length) return;
  const [window] = await query<{ seconds: number }>(`SELECT greatest(1, ceil(extract(epoch FROM available_at - now())))::int AS seconds
    FROM contextai.auth_email_cooldowns WHERE recipient_hash = $1`, [recipient]);
  throw new AppError(429, "auth_rate_limited", "Wait before requesting another code.", window?.seconds ?? cooldown);
}

function checkDelivery(error: AuthError | null, cooldown: number) {
  // A recipient-specific provider response must not reveal whether the address has an account.
  if (error && error.code !== "over_email_send_rate_limit" && (!error.status || error.status === 429 || error.status >= 500)) {
    throw authFailure(error, cooldown);
  }
}

export async function handleAccountAction(input: z.infer<typeof accountAction>) {
  const env = requireAuthConfig();
  if (input.action === "signup") {
    if (!await signupAvailable(env)) throw new AppError(403, "auth_signup_closed", "Registration is currently paused.");
    if (env.hosted && !input.adult) throw new AppError(400, "auth_adult_required", "Confirm that you are at least 18 years old.");
  }
  const client = await accountClient();
  const { auth } = client;
  const resendAfter = env.CONTEXTAI_AUTH_EMAIL_COOLDOWN_SECONDS;
  if ("email" in input) {
    const db = await database();
    const recipient = privateRecipient(input.email, env.SUPABASE_SECRET_KEY);
    const deliversEmail = input.action === "signup" || input.action === "recover" || input.action === "resend";
    await db.transaction(async (query) => {
      if (deliversEmail) await reserveEmail(query, recipient, resendAfter);
      await charge(query, `auth:${deliversEmail ? "delivery" : "verify"}:${recipient}`, deliversEmail ? 4 : 10, 900);
      await charge(query, deliversEmail ? "auth:global:delivery" : "auth:global:verify", deliversEmail ? 24 : 120, 900);
      if (deliversEmail && env.CONTEXTAI_AUTH_EMAILS_PER_HOUR && env.CONTEXTAI_AUTH_EMAILS_PER_DAY) {
        const hourly = env.CONTEXTAI_AUTH_EMAILS_PER_HOUR;
        const daily = env.CONTEXTAI_AUTH_EMAILS_PER_DAY;
        if (input.action === "signup") {
          await charge(query, "auth:signup:hour", Math.floor(hourly / 2), 3600);
          await charge(query, "auth:signup:day", Math.floor(daily / 2), 86400);
        }
        await charge(query, "auth:mail:hour", hourly, 3600);
        await charge(query, "auth:mail:day", daily, 86400);
      }
      await query("DELETE FROM contextai.rate_limits WHERE window_start < now() - interval '2 days' AND bucket LIKE 'auth:%'");
      if (deliversEmail) await query("DELETE FROM contextai.auth_email_cooldowns WHERE available_at < now() - interval '1 day'");
    });
  }

  switch (input.action) {
    case "signup": {
      const { data, error } = await auth.signUp({ email: input.email, password: input.password,
        ...(env.hosted ? { options: { data: { contextai_pilot_adult: true } } } : {}) });
      if (error) {
        if (env.hosted && !await signupAvailable(env)) {
          throw new AppError(403, "auth_signup_closed", "Registration is currently paused.");
        }
        if (error.code === "user_already_exists" || error.code === "email_exists" || error.code === "over_email_send_rate_limit") {
          return { next: "confirm", resendAfter };
        }
        throw authFailure(error, resendAfter);
      }
      if (data.session) {
        await auth.signOut({ scope: "local" });
        throw new AppError(503, "auth_confirmation_required", "Email confirmation must be enabled for this project.");
      }
      return { next: "confirm", resendAfter };
    }
    case "login": {
      const { data, error } = await auth.signInWithPassword({ email: input.email, password: input.password });
      if (error) throw authFailure(error);
      if (!data.user?.email_confirmed_at) {
        await auth.signOut({ scope: "local" });
        throw new AppError(403, "auth_email_unverified", "Verify your email before signing in.");
      }
      return { next: "workspace" };
    }
    case "confirm": {
      const { error } = await auth.verifyOtp({ type: "email", email: input.email, token: input.code });
      if (error) throw authFailure(error);
      return { next: "workspace" };
    }
    case "resend": {
      const { error } = await auth.resend({ type: "signup", email: input.email });
      checkDelivery(error, resendAfter);
      return { next: "confirm", resendAfter };
    }
    case "recover": {
      const { error } = await auth.resetPasswordForEmail(input.email);
      checkDelivery(error, resendAfter);
      return { next: "recovery_code", resendAfter };
    }
    case "verify_recovery": {
      const recovered = isolatedClient().auth;
      const verification = await recovered.verifyOtp({ type: "recovery", email: input.email, token: input.code });
      if (verification.error) throw authFailure(verification.error);
      if (!verification.data.session || !z.uuid().safeParse(verification.data.user?.id).success) {
        throw new AppError(503, "auth_unavailable", "The account service is temporarily unavailable.");
      }
      const proof = await grantRecovery(await database(), verification.data.session, env.SUPABASE_SECRET_KEY);
      const { name, ...options } = authCookieOptions(env.secure, true);
      (await cookies()).set(name, proof, { ...options, maxAge: recoveryLifetime });
      return { next: "reset", expiresIn: recoveryLifetime };
    }
    case "reset": {
      const jar = await cookies();
      const { name, ...options } = authCookieOptions(env.secure, true);
      const recovered = isolatedClient().auth;
      const failure = await completeRecovery(await database(), jar.get(name)?.value ?? "", env.SUPABASE_SECRET_KEY,
        async (query, session, owner) => {
          await charge(query, `auth:reset:${owner}`, 8, 900);
          const result = await recovered.setSession(session);
          if (result.error) return authFailure(result.error);
          if (result.data.user?.id !== owner) return new AppError(401, "auth_recovery_expired", "Verify a new recovery code to continue.");
          const update = await recovered.updateUser({ password: input.password });
          return update.error ? authFailure(update.error) : undefined;
        });
      if (failure) throw failure;
      jar.set(name, "", { ...options, maxAge: 0 });
      await recovered.signOut({ scope: "global" });
      await auth.signOut({ scope: "local" });
      return { next: "login" };
    }
    case "save_profile": {
      await verifiedAccount();
      const { error } = await auth.updateUser({ data: { display_name: input.name } });
      if (error) throw authFailure(error);
      return { name: input.name };
    }
    case "change_password": {
      const user = await verifiedAccount();
      if (!user.email) throw new AppError(403, "auth_rejected", "Account verification failed.");
      const db = await database();
      await charge(db.query, `auth:change:${user.id}`, 4, 900);
      const reauth = isolatedClient().auth;
      const verified = await reauth.signInWithPassword({ email: user.email, password: input.currentPassword });
      if (verified.error) throw authFailure(verified.error);
      if (verified.data.user?.id !== user.id) throw new AppError(403, "auth_rejected", "Account verification failed.");
      const error = await db.transaction(async (query) => {
        await query("SELECT 1 FROM contextai.auth_recovery WHERE owner_user_id = $1 FOR UPDATE", [user.id]);
        const update = await reauth.updateUser({ current_password: input.currentPassword, password: input.password });
        if (!update.error) await query("DELETE FROM contextai.auth_recovery WHERE owner_user_id = $1", [user.id]);
        return update.error;
      });
      await reauth.signOut({ scope: error ? "local" : "global" });
      if (error) throw authFailure(error);
      await auth.signOut({ scope: "local" });
      return { next: "login" };
    }
    case "logout": {
      const { error } = await auth.signOut({ scope: "local" });
      if (error) throw authFailure(error);
      return { next: "login" };
    }
    case "delete": {
      const user = await verifiedAccount();
      if (user.email?.toLowerCase() !== input.confirmation) {
        throw new AppError(400, "auth_confirmation_mismatch", "Enter the email address of this account.");
      }
      const db = await database();
      await charge(db.query, `auth:delete:${user.id}`, 4, 900);
      const reauth = isolatedClient().auth;
      const verified = await reauth.signInWithPassword({ email: input.confirmation, password: input.password });
      if (verified.error) throw authFailure(verified.error);
      if (verified.data.user?.id !== user.id) throw new AppError(403, "auth_rejected", "Account verification failed.");
      await reauth.signOut({ scope: "local" });
      await purgeAccountData(db, user.id);
      const { error } = await isolatedClient(true).auth.admin.deleteUser(user.id);
      if (error && error.status !== 404) throw new AppError(503, "auth_delete_pending", "Workspace data was removed. Retry to finish deleting the account.");
      await db.query("DELETE FROM contextai.pending_account_deletions WHERE user_id = $1", [user.id]);
      await db.query("DELETE FROM contextai.rate_limits WHERE bucket IN ($1, $2, $3)", [`auth:delete:${user.id}`,
        `auth:delivery:${privateRecipient(input.confirmation, env.SUPABASE_SECRET_KEY)}`,
        `auth:verify:${privateRecipient(input.confirmation, env.SUPABASE_SECRET_KEY)}`]);
      await auth.signOut({ scope: "local" });
      return { next: "gone" };
    }
  }
}
