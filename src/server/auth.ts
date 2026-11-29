import { createHmac } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { createClient, type AuthError } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { z } from "zod";
import { purgeAccountData } from "./accounts";
import { authCookieOptions } from "./auth-cookies";
import { authConfig } from "./config";
import { database } from "./db";
import { AppError } from "./errors";
import { charge } from "./store";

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
const password = z.string().min(1).max(72).refine((value) => Buffer.byteLength(value) <= 72);
const newPassword = password.refine((value) => value.length >= 12, "Use at least 12 characters.");
const code = z.string().regex(/^\d{6,10}$/);
export const accountAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("login"), email, password }).strict(),
  z.object({ action: z.literal("signup"), email, password: newPassword }).strict(),
  z.object({ action: z.literal("confirm"), email, code }).strict(),
  z.object({ action: z.literal("resend"), email }).strict(),
  z.object({ action: z.literal("recover"), email }).strict(),
  z.object({ action: z.literal("reset"), email, code, password: newPassword }).strict(),
  z.object({ action: z.literal("logout") }).strict(),
  z.object({ action: z.literal("delete"), password, confirmation: email }).strict(),
]);

function authFailure(error: AuthError) {
  if (error.status === 429) return new AppError(429, "auth_rate_limited", "Too many attempts. Please try again later.", 60);
  if (!error.status || error.status >= 500) return new AppError(503, "auth_unavailable", "The account service is temporarily unavailable.");
  if (error.code === "otp_expired") return new AppError(400, "auth_code_invalid", "This code is invalid or expired. Request a new code.");
  if (error.code === "email_not_confirmed") return new AppError(403, "auth_email_unverified", "Verify your email before signing in.");
  if (error.code === "email_address_not_authorized") return new AppError(503, "auth_mail_unavailable", "Email delivery is unavailable for this address.");
  if (error.code === "weak_password" || error.code === "same_password") return new AppError(400, "auth_password_rejected", "Choose a different, stronger password.");
  return new AppError(400, "auth_rejected", "Check your email, password or verification code and try again.");
}

const privateRecipient = (email: string, secret: string) => createHmac("sha256", secret).update(email).digest("hex");

export async function handleAccountAction(input: z.infer<typeof accountAction>) {
  const env = requireAuthConfig();
  const client = await accountClient();
  const { auth } = client;
  if ("email" in input) {
    const db = await database();
    const recipient = privateRecipient(input.email, env.SUPABASE_SECRET_KEY);
    const deliversEmail = input.action === "signup" || input.action === "recover" || input.action === "resend";
    await db.transaction(async (query) => {
      await charge(query, `auth:${deliversEmail ? "delivery" : "verify"}:${recipient}`, deliversEmail ? 4 : 10, 900);
      await charge(query, deliversEmail ? "auth:global:delivery" : "auth:global:verify", deliversEmail ? 24 : 120, 900);
      await query("DELETE FROM contextai.rate_limits WHERE window_start < now() - interval '2 days' AND bucket LIKE 'auth:%'");
    });
  }

  switch (input.action) {
    case "signup": {
      const { data, error } = await auth.signUp({ email: input.email, password: input.password });
      if (error) {
        if (error.code === "user_already_exists" || error.code === "email_exists") return { next: "confirm" };
        throw authFailure(error);
      }
      if (data.session) {
        await auth.signOut({ scope: "local" });
        throw new AppError(503, "auth_confirmation_required", "Email confirmation must be enabled for this project.");
      }
      return { next: "confirm" };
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
      if (error && (!error.status || error.status === 429 || error.status >= 500)) throw authFailure(error);
      return { next: "confirm" };
    }
    case "recover": {
      const { error } = await auth.resetPasswordForEmail(input.email);
      if (error && (!error.status || error.status === 429 || error.status >= 500)) throw authFailure(error);
      return { next: "reset" };
    }
    case "reset": {
      // Recovery sessions never enter the browser cookie jar.
      const recovered = isolatedClient().auth;
      const verification = await recovered.verifyOtp({ type: "recovery", email: input.email, token: input.code });
      if (verification.error) throw authFailure(verification.error);
      const update = await recovered.updateUser({ password: input.password });
      await recovered.signOut({ scope: "global" });
      if (update.error) throw authFailure(update.error);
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
