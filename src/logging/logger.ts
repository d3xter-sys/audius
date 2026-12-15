import { pino, type Logger } from 'pino';

const level = process.env.NODE_ENV === 'test' ? 'silent' : (process.env.LOG_LEVEL ?? 'info');
const pretty = process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'test';

/**
 * Structured JSON logging in production, pretty output in development.
 * Secrets are redacted wherever they could appear in a log object.
 */
export const logger: Logger = pino({
  level,
  base: { app: 'audius' },
  redact: {
    paths: [
      'token',
      'password',
      'authorization',
      'clientSecret',
      'accessToken',
      '*.token',
      '*.password',
      '*.authorization',
      '*.clientSecret',
      '*.accessToken',
      'req.headers.authorization',
    ],
    censor: '[redacted]',
  },
  ...(pretty
    ? {
        transport: {
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname,app' },
        },
      }
    : {}),
});

export function childLogger(module: string): Logger {
  return logger.child({ module });
}
