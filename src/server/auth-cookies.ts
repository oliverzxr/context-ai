export function authCookieOptions(secure: boolean) {
  return { name: secure ? "__Host-contextai-auth" : "contextai-auth",
    httpOnly: true, sameSite: "lax" as const, secure, path: "/" };
}
