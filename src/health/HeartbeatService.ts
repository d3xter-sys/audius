import type { Analytics } from '../analytics/types.js';
import type { StatusProvider } from './StatusProvider.js';

export const BOT_VERSION = '1.0.0';

/** Writes a status row for the dashboard every 30 seconds. */
export class HeartbeatService {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly status: StatusProvider,
    private readonly analytics: Analytics,
    private readonly intervalMs = 30_000,
  ) {}

  start(): void {
    void this.beat();
    this.timer = setInterval(() => void this.beat(), this.intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async beat(): Promise<void> {
    const s = this.status.snapshot();
    await this.analytics.heartbeat({
      startedAt: new Date(s.startedAt),
      version: BOT_VERSION,
      gatewayStatus: s.gateway,
      gatewayPingMs: s.gatewayPingMs,
      lavalinkStatus: s.lavalink,
      lavalinkNodes: s.lavalinkNodes,
      guildCount: s.guilds,
      activeSessions: s.activeSessions,
    });
  }
}
