import { pino, type Logger, type LevelWithSilent } from 'pino';

/** Structured JSON logger. Sensitive fields are redacted here as a last line of defense. */
export function createLogger(level: LevelWithSilent = 'info'): Logger {
  return pino({
    level,
    redact: {
      paths: [
        '*.cpf',
        '*.password',
        '*.authorization',
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers["x-signature"]',
        'res.headers["set-cookie"]',
      ],
      censor: '[REDACTED]',
    },
  });
}
