import type { Analytics, AnalyticsStatus } from './types.js';

/** Used when no DATABASE_URL is configured: the bot runs normally without recording anything. */
export class NoopAnalytics implements Analytics {
  readonly status: AnalyticsStatus = 'disabled';
  private errors: number[] = [];

  async start(): Promise<void> {}
  async stop(): Promise<void> {}
  guildSeen(): void {}
  sessionStarted(): void {}
  sessionEnded(): void {}
  playback(): void {}
  command(): void {}
  settings(): void {}
  serviceEvent(level: string): void {
    if (level === 'ERROR') this.errors.push(Date.now());
  }
  async heartbeat(): Promise<void> {}
  recentErrorCount(): number {
    const cutoff = Date.now() - 3_600_000;
    this.errors = this.errors.filter((t) => t >= cutoff);
    return this.errors.length;
  }
  async flush(): Promise<void> {}
}
