import type { ErrorRequestHandler, RequestHandler } from 'express';
import { HttpError } from '../errors.js';

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new HttpError(404, 'not found'));
};

/** Errors thrown by body-parser carry a client-safe status and `expose: true`. */
function isExposedClientError(err: unknown): err is { status: number; message: string } {
  if (typeof err !== 'object' || err === null) return false;
  const { status, expose } = err as { status?: unknown; expose?: unknown };
  return typeof status === 'number' && status >= 400 && status < 500 && expose === true;
}

/**
 * Central error handler. Client errors keep their status and a short message;
 * everything else is logged with the request id and answered with a generic 500,
 * so internal details (SQL, provider responses, stack traces) never reach the caller.
 */
export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }

  if (isExposedClientError(err)) {
    res
      .status(err.status)
      .json({ error: err.status === 413 ? 'payload too large' : 'bad request' });
    return;
  }

  req.log.error({ err }, 'unhandled error');
  res.status(500).json({ error: 'internal error' });
};
