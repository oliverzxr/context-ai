import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authConfig, matchesAccountOrigin } from "./server/config";
import { authCookieOptions } from "./server/auth-cookies";

export async function proxy(request: NextRequest) {
  const env = authConfig();
  if (!env) return NextResponse.redirect(new URL("/", request.url));
  const redirect = () => NextResponse.redirect(new URL("/?view=login", env.origin));
  if (!matchesAccountOrigin(env, request.headers, request.nextUrl.host)) return redirect();
  let response = NextResponse.next({ request });
  const client = createServerClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    cookieOptions: authCookieOptions(env.secure),
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(entries) {
        for (const { name, value } of entries) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of entries) response.cookies.set(name, value, options);
      },
    },
  });
  const { data } = await client.auth.getUser();
  if (!data.user?.email_confirmed_at) {
    const denied = redirect();
    for (const cookie of response.cookies.getAll()) denied.cookies.set(cookie);
    denied.headers.set("Cache-Control", "no-store");
    return denied;
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = { matcher: ["/app", "/account"] };
