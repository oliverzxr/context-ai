import { APICallError } from "ai";

export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public retryAfter?: number) {
    super(message);
  }
}

export function publicError(error: unknown) {
  if (error instanceof AppError) return error;
  if (error instanceof DOMException && error.name === "TimeoutError") {
    return new AppError(504, "provider_timeout", "The AI provider took too long to respond. Try again in a moment.");
  }
  if (APICallError.isInstance(error)) {
    const status = error.statusCode ?? 0;
    if (status === 429) return new AppError(429, "provider_rate_limited", "Gemini quota is temporarily unavailable. Try again later.", 60);
    if (status === 401 || status === 403 || (status === 400 && error.responseBody?.includes("API_KEY_INVALID"))) {
      return new AppError(403, "provider_authentication", "Gemini rejected the credential. Verify the key and project access.");
    }
    if (status === 404) return new AppError(409, "provider_model_unavailable", "This Gemini model is unavailable to the configured project.");
    if (status >= 500 || !status) return new AppError(503, "provider_unavailable", "Gemini is temporarily unavailable. Try again later.");
  }
  // Provider and database errors can contain URLs, tokens or customer text.
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  const safeCode = typeof code === "string" && /^[A-Z_0-9]{2,48}$/.test(code) ? code : undefined;
  console.error("ContextAI request failed.", {
    name: error instanceof Error ? error.name : "UnknownError",
    code: safeCode,
    upstreamStatus: APICallError.isInstance(error) ? error.statusCode : undefined,
  });
  return new AppError(500, "internal_error", "Something went wrong. Try again in a moment.");
}
