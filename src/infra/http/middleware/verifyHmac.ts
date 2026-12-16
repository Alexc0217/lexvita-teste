import type { RequestHandler } from 'express';
import { validateHmac } from '../hmac.js';
import { HttpError } from '../errors.js';

/**
 * Rejects the request with 401 unless it carries a valid, fresh HMAC signature.
 * Must run after `express.raw()` and before anything reads or parses the body.
 */
export function verifyHmac(secret: string): RequestHandler {
  return (req, _res, next) => {
    const rawBody: unknown = req.body;
    const valid =
      Buffer.isBuffer(rawBody) &&
      validateHmac(rawBody, req.get('x-signature'), req.get('x-timestamp'), secret);

    next(valid ? undefined : new HttpError(401, 'invalid signature'));
  };
}

/** Replaces the raw Buffer body with parsed JSON. Use only after the signature was verified. */
export const parseRawJson: RequestHandler = (req, _res, next) => {
  try {
    req.body = JSON.parse((req.body as Buffer).toString('utf8')) as unknown;
    next();
  } catch {
    next(new HttpError(400, 'invalid json'));
  }
};
