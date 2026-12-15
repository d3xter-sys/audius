export type PlayerAction = 'previous' | 'pause' | 'resume' | 'skip' | 'lyrics' | 'stop';

export type ParsedCustomId =
  | { scope: 'player'; sessionId: string; action: PlayerAction }
  | { scope: 'queue'; sessionId: string; page: number }
  | { scope: 'lyrics'; lyricsId: string; page: number };

const PLAYER_ACTIONS: readonly PlayerAction[] = ['previous', 'pause', 'resume', 'skip', 'lyrics', 'stop'];

export const playerId = (sessionId: string, action: PlayerAction): string => `audius:p:${sessionId}:${action}`;
export const queueId = (sessionId: string, page: number): string => `audius:q:${sessionId}:${page}`;
export const lyricsId = (id: string, page: number): string => `audius:l:${id}:${page}`;

/** Parses a component custom id. Returns null for anything that is not an AUDIUS control. */
export function parseCustomId(customId: string): ParsedCustomId | null {
  const parts = customId.split(':');
  if (parts.length !== 4 || parts[0] !== 'audius') return null;
  const [, scope, id, last] = parts as [string, string, string, string];
  if (!/^[a-z0-9-]{4,36}$/i.test(id)) return null;
  if (scope === 'p') {
    return PLAYER_ACTIONS.includes(last as PlayerAction)
      ? { scope: 'player', sessionId: id, action: last as PlayerAction }
      : null;
  }
  if (scope === 'q' || scope === 'l') {
    const page = Number(last);
    if (!Number.isInteger(page) || page < 0 || page > 10_000) return null;
    return scope === 'q' ? { scope: 'queue', sessionId: id, page } : { scope: 'lyrics', lyricsId: id, page };
  }
  return null;
}
