import type { z } from 'zod';

/** An error whose message is safe to send to the client. Anything else becomes a generic 500. */
export class HttpError extends Error {
  override readonly name = 'HttpError';

  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Validates `input` against `schema`, throwing a 400 that never echoes the rejected payload. */
export function parseBody<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new HttpError(400, 'invalid body');
  return result.data as z.infer<T>;
}
