import { createHmac, timingSafeEqual } from 'node:crypto';

const TIME_WINDOW_SECONDS = 300; // ±5 minutes

/**
 * Validates the HMAC-SHA256 signature of a webhook request.
 *
 * Expected headers:
 *   X-Timestamp: Unix timestamp (seconds)
 *   X-Signature: sha256=<hex(HMAC-SHA256(secret, timestamp + "." + rawBody))>
 *
 * Returns false immediately if the timestamp is outside the allowed window
 * (replay of old requests cannot pass) or if the signature is wrong.
 */
export function validateHmac(
  rawBody: Buffer,
  signatureHeader: unknown,
  timestampHeader: unknown,
  secret: string,
): boolean {
  if (typeof signatureHeader !== 'string' || typeof timestampHeader !== 'string') return false;

  const timestamp = parseInt(timestampHeader, 10);
  if (!Number.isInteger(timestamp)) return false;

  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > TIME_WINDOW_SECONDS) return false;

  const mac = createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest('hex');

  const expected = Buffer.from(`sha256=${mac}`, 'utf8');
  const actual = Buffer.from(signatureHeader, 'utf8');

  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

/** Helper used in tests to sign a request body. */
export function signRequest(
  secret: string,
  rawBody: Buffer,
  timestamp?: number,
): { signature: string; timestamp: number } {
  const ts = timestamp ?? Math.floor(Date.now() / 1000);
  const mac = createHmac('sha256', secret).update(`${ts}.`).update(rawBody).digest('hex');
  return { signature: `sha256=${mac}`, timestamp: ts };
}
