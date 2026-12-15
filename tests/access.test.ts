import { describe, expect, it } from 'vitest';
import { assertCanControl, assertCanPlay } from '../src/music/access.js';
import { UserError } from '../src/utils/errors.js';
import { parseCustomId, playerId, queueId, lyricsId } from '../src/ui/customIds.js';

const session = { voiceChannelId: 'vc-1' };

describe('voice channel permissions', () => {
  it('lets a user in the same channel control playback', () => {
    expect(() => assertCanControl(session, 'vc-1')).not.toThrow();
  });
  it('rejects users outside voice', () => {
    expect(() => assertCanControl(session, null)).toThrowError(expect.objectContaining({ code: 'NOT_IN_VOICE' }));
    expect(() => assertCanControl(session, undefined)).toThrow(UserError);
  });
  it('rejects users in another channel', () => {
    expect(() => assertCanControl(session, 'vc-2')).toThrowError(expect.objectContaining({ code: 'WRONG_CHANNEL' }));
  });
  it('rejects control when nothing is playing', () => {
    expect(() => assertCanControl(null, 'vc-1')).toThrowError(expect.objectContaining({ code: 'NO_SESSION' }));
  });
  it('play requires voice, and the right channel when a session exists', () => {
    expect(assertCanPlay(null, 'vc-9')).toBe('vc-9');
    expect(assertCanPlay(session, 'vc-1')).toBe('vc-1');
    expect(() => assertCanPlay(null, null)).toThrowError(expect.objectContaining({ code: 'NOT_IN_VOICE' }));
    expect(() => assertCanPlay(session, 'vc-2')).toThrowError(expect.objectContaining({ code: 'WRONG_CHANNEL' }));
  });
});

describe('button custom ids', () => {
  it('round-trips player actions with the session id', () => {
    for (const action of ['previous', 'pause', 'resume', 'skip', 'stop'] as const) {
      expect(parseCustomId(playerId('abcd1234', action))).toEqual({ scope: 'player', sessionId: 'abcd1234', action });
    }
  });
  it('round-trips pagers', () => {
    expect(parseCustomId(queueId('abcd1234', 3))).toEqual({ scope: 'queue', sessionId: 'abcd1234', page: 3 });
    expect(parseCustomId(lyricsId('lyr-0001', 0))).toEqual({ scope: 'lyrics', lyricsId: 'lyr-0001', page: 0 });
  });
  it('scopes ids to a session so old messages cannot match a new one', () => {
    const a = parseCustomId(playerId('session-a', 'skip'));
    const b = parseCustomId(playerId('session-b', 'skip'));
    expect(a && 'sessionId' in a && a.sessionId).not.toBe(b && 'sessionId' in b && b.sessionId);
  });
  it('rejects foreign or malformed ids', () => {
    for (const id of ['', 'other:p:abcd:skip', 'audius:p:abcd:explode', 'audius:x:abcd:1', 'audius:q:abcd:-1', 'audius:q:abcd:1.5', 'audius:p:ab:skip', 'audius:p:abcd', 'audius:p:abcd:skip:extra', 'audius:p:a b c d:skip']) {
      expect(parseCustomId(id), id).toBeNull();
    }
  });
});
