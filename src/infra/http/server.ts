import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Logger } from 'pino';
import type { AppServices } from '../../application/ports.js';
import type { AppConfig } from '../../config.js';
import { createChatRouter } from './chatRouter.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createWebhookRouter } from './webhookRouter.js';

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../public');
const REQUEST_ID_RE = /^[\w-]{1,64}$/;

export interface AppDependencies {
  services: AppServices;
  config: Pick<AppConfig, 'HMAC_SECRET' | 'DEMO_CHAT_ENABLED'>;
  logger: Logger;
  /** Resolves when downstream dependencies (DB) are reachable; rejects otherwise. */
  checkReadiness: () => Promise<void>;
}

export function createApp({ services, config, logger, checkReadiness }: AppDependencies): Express {
  const app = express();
  app.disable('x-powered-by');

  app.use(helmet());
  app.use(
    pinoHttp({
      logger,
      // Reuse a well-formed upstream id for tracing; never trust arbitrary header content.
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id'];
        const id =
          typeof incoming === 'string' && REQUEST_ID_RE.test(incoming) ? incoming : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url === '/health' },
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
      // Keep access logs lean: no headers (user agent, cookies, signatures) in every line.
      serializers: {
        req: (req: { id: unknown; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          url: req.url,
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
      // The real cause is already logged by errorHandler; skip pino-http's synthetic error.
      customErrorObject: (_req, _res, _err, val: Record<string, unknown>) => ({
        ...val,
        err: undefined,
      }),
    }),
  );

  app.get('/health', async (req, res) => {
    try {
      await checkReadiness();
      res.status(200).json({ status: 'ok' });
    } catch (err) {
      req.log.warn({ err }, 'readiness check failed');
      res.status(503).json({ status: 'unavailable' });
    }
  });

  app.use(createWebhookRouter(services, config.HMAC_SECRET));

  if (config.DEMO_CHAT_ENABLED) {
    app.use(createChatRouter(services));
    // The demo UI loads React/Babel from unpkg and compiles JSX in the browser, so it
    // needs a looser CSP than the API. Scoped to the static files only.
    app.use(
      helmet.contentSecurityPolicy({
        directives: {
          scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", 'https://unpkg.com'],
          // The demo is served over plain HTTP; upgrading would break its fetch('/chat').
          upgradeInsecureRequests: null,
        },
      }),
      express.static(PUBLIC_DIR),
    );
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
