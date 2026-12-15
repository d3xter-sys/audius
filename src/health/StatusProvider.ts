import { Status, type Client } from 'discord.js';
import type { Analytics, AnalyticsStatus } from '../analytics/types.js';
import type { LavalinkService, LavalinkStatus } from '../music/lavalink/LavalinkService.js';
import type { SessionManager } from '../music/session/SessionManager.js';

export interface StatusSnapshot {
  startedAt: number;
  uptimeMs: number;
  gateway: 'connected' | 'connecting' | 'disconnected';
  gatewayPingMs: number | null;
  lavalink: LavalinkStatus;
  lavalinkNodes: number;
  database: AnalyticsStatus;
  guilds: number;
  activeSessions: number;
}

export class StatusProvider {
  constructor(
    private readonly client: Client,
    private readonly lavalink: LavalinkService,
    private readonly analytics: Analytics,
    private readonly sessions: SessionManager,
    readonly startedAt: number,
  ) {}

  snapshot(): StatusSnapshot {
    const ws = this.client.ws.status;
    const gateway =
      ws === Status.Ready
        ? 'connected'
        : ws === Status.Connecting || ws === Status.Reconnecting || ws === Status.Resuming || ws === Status.Identifying
          ? 'connecting'
          : 'disconnected';
    const ping = this.client.ws.ping;
    return {
      startedAt: this.startedAt,
      uptimeMs: Date.now() - this.startedAt,
      gateway: this.client.isReady() ? gateway : gateway === 'connected' ? 'connecting' : gateway,
      gatewayPingMs: Number.isFinite(ping) && ping >= 0 ? Math.round(ping) : null,
      lavalink: this.lavalink.status(),
      lavalinkNodes: this.lavalink.nodeCount(),
      database: this.analytics.status,
      guilds: this.client.guilds.cache.size,
      activeSessions: this.sessions.size,
    };
  }
}
