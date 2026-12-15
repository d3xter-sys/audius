import type { GuildSession } from './GuildSession.js';

/**
 * Registry of live sessions, one per guild. Guarantees a guild never has two sessions
 * and that concurrent "play" commands share a single in-flight creation.
 */
export class SessionManager {
  private readonly sessions = new Map<string, GuildSession>();
  private readonly creating = new Map<string, Promise<GuildSession>>();

  get(guildId: string): GuildSession | undefined {
    const session = this.sessions.get(guildId);
    return session && !session.isEnded ? session : undefined;
  }

  all(): GuildSession[] {
    return [...this.sessions.values()].filter((s) => !s.isEnded);
  }

  get size(): number {
    return this.all().length;
  }

  async getOrCreate(guildId: string, factory: () => Promise<GuildSession>): Promise<GuildSession> {
    const existing = this.get(guildId);
    if (existing) return existing;
    const inFlight = this.creating.get(guildId);
    if (inFlight) return inFlight;
    const promise = factory()
      .then((session) => {
        this.sessions.set(guildId, session);
        return session;
      })
      .finally(() => {
        this.creating.delete(guildId);
      });
    this.creating.set(guildId, promise);
    return promise;
  }

  /** Removes a session from the registry (only if it is still the registered one). */
  remove(session: GuildSession): void {
    if (this.sessions.get(session.guildId) === session) this.sessions.delete(session.guildId);
  }
}
