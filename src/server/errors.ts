export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public retryAfter?: number) {
    super(message);
  }
}

export function publicError(error: unknown) {
  if (error instanceof AppError) return error;
  // Provider and database errors can contain URLs, tokens or customer text.
  console.error("ContextAI request failed.", error instanceof Error ? error.name : "UnknownError");
  return new AppError(500, "internal_error", "Something went wrong. Try again in a moment.");
}
