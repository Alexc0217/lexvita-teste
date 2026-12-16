import type { Server } from 'node:http';
import type { AppServices } from './application/ports.js';
import { loadConfig } from './config.js';
import { AuditRepositoryMySQL } from './infra/db/auditRepository.js';
import { CaseRepositoryMySQL } from './infra/db/caseRepository.js';
import { CustomerRepositoryMySQL } from './infra/db/customerRepository.js';
import { HandoffRepositoryMySQL } from './infra/db/handoffRepository.js';
import { createPool } from './infra/db/pool.js';
import { RateLimitRepositoryMySQL } from './infra/db/rateLimitRepository.js';
import { ReplayRepositoryMySQL } from './infra/db/replayRepository.js';
import { createApp } from './infra/http/server.js';
import { createLlm } from './infra/llm/factory.js';
import { createLogger } from './infra/logging/logger.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL);
  const pool = createPool(config);
  const llm = await createLlm(config);

  const services: AppServices = {
    llm,
    customerRepo: new CustomerRepositoryMySQL(pool),
    caseRepo: new CaseRepositoryMySQL(pool),
    auditRepo: new AuditRepositoryMySQL(pool),
    handoffRepo: new HandoffRepositoryMySQL(pool),
    rateLimitRepo: new RateLimitRepositoryMySQL(pool),
    replayRepo: new ReplayRepositoryMySQL(pool),
  };

  const app = createApp({
    services,
    config,
    logger,
    checkReadiness: async () => {
      await pool.query('SELECT 1');
    },
  });

  const server: Server = app.listen(config.PORT, () => {
    logger.info(
      { port: config.PORT, llmProvider: config.LLM_PROVIDER, demoChat: config.DEMO_CHAT_ENABLED },
      'service listening',
    );
  });

  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');

    // Force exit if in-flight requests do not drain in time.
    setTimeout(() => {
      logger.error('graceful shutdown timed out');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();

    server.close((closeErr) => {
      pool
        .end()
        .catch((err: unknown) => logger.error({ err }, 'error closing database pool'))
        .finally(() => {
          if (closeErr) logger.error({ err: closeErr }, 'error closing http server');
          process.exit(closeErr ? 1 : 0);
        });
    });
    server.closeIdleConnections();
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  process.on('unhandledRejection', (reason) => {
    logger.fatal({ err: reason }, 'unhandled promise rejection');
    shutdown('SIGTERM');
  });
}

bootstrap().catch((err: unknown) => {
  // The logger may not exist yet (e.g. invalid config), so fall back to stderr.
  console.error('Failed to start service:', err instanceof Error ? err.message : err);
  process.exit(1);
});
