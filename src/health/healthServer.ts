import { createServer, type Server } from 'node:http';
import { childLogger } from '../logging/logger.js';
import type { StatusSnapshot } from './StatusProvider.js';

const log = childLogger('health');

/**
 * Tiny HTTP server for container health checks.
 *   GET /healthz  process is alive (always 200)
 *   GET /readyz   200 only when Discord and Lavalink are connected, otherwise 503
 * The body never contains secrets or guild details.
 */
export function startHealthServer(port: number, snapshot: () => StatusSnapshot): Server | null {
  if (port === 0) return null;
  const server = createServer((req, res) => {
    const url = req.url ?? '/';
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET') {
      res.statusCode = 405;
      res.end('{"error":"method not allowed"}');
      return;
    }
    if (url === '/healthz') {
      res.statusCode = 200;
      res.end('{"status":"ok"}');
      return;
    }
    if (url === '/readyz') {
      const s = snapshot();
      const ready = s.gateway === 'connected' && s.lavalink === 'connected';
      res.statusCode = ready ? 200 : 503;
      res.end(
        JSON.stringify({
          status: ready ? 'ready' : 'degraded',
          gateway: s.gateway,
          lavalink: s.lavalink,
          database: s.database,
          uptimeSeconds: Math.floor(s.uptimeMs / 1000),
        }),
      );
      return;
    }
    res.statusCode = 404;
    res.end('{"error":"not found"}');
  });
  server.on('error', (error) => log.error({ err: error.message }, 'Health server error'));
  server.listen(port, '0.0.0.0', () => log.info({ port }, 'Health server listening'));
  return server;
}
