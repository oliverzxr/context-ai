export function authCookieOptions(secure: boolean, recovery = false) {
  const prefix = process.env.CONTEXTAI_STAGING === "true" ? "contextai-staging" : "contextai";
  const name = recovery ? `${prefix}-recovery` : `${prefix}-auth`;
  return { name: secure ? `__Host-${name}` : name,
    httpOnly: true, sameSite: "lax" as const, secure, path: "/" };
}

export function workspaceCookieName() {
  return process.env.CONTEXTAI_STAGING === "true" ? "contextai_staging_session" : "contextai_session";
}
