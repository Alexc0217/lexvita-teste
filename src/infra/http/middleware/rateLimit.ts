import type { RateLimitRepository } from '../../../application/ports.js';
import { HttpError } from '../errors.js';

export const RATE_LIMIT_PER_MINUTE = 10;

/** Throws 429 when `phone` exceeded the per-minute quota. Counts the current request. */
export async function enforceRateLimit(
  repo: RateLimitRepository,
  phone: string,
  limitPerMinute = RATE_LIMIT_PER_MINUTE,
): Promise<void> {
  const allowed = await repo.checkAndIncrement(phone, limitPerMinute);
  if (!allowed) throw new HttpError(429, 'rate limit exceeded');
}
