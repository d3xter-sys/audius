import { UserError } from '../utils/errors.js';
import type { GuildSessionView } from './types.js';

/**
 * Rules for who may control playback. A user must be connected to the same voice channel as the
 * bot. Used by both prefix commands and player buttons so they can never diverge.
 */
export function assertCanControl(
  session: Pick<GuildSessionView, 'voiceChannelId'> | undefined | null,
  userVoiceChannelId: string | null | undefined,
): void {
  if (!session) throw new UserError('Nothing is playing in this server.', 'NO_SESSION');
  if (!userVoiceChannelId) {
    throw new UserError('Join the voice channel I am in to control playback.', 'NOT_IN_VOICE');
  }
  if (userVoiceChannelId !== session.voiceChannelId) {
    throw new UserError(`Join <#${session.voiceChannelId}> to control playback.`, 'WRONG_CHANNEL');
  }
}

/** Rules for starting or adding to playback. */
export function assertCanPlay(
  session: Pick<GuildSessionView, 'voiceChannelId'> | undefined | null,
  userVoiceChannelId: string | null | undefined,
): string {
  if (!userVoiceChannelId) throw new UserError('Join a voice channel first, then try again.', 'NOT_IN_VOICE');
  if (session && session.voiceChannelId !== userVoiceChannelId) {
    throw new UserError(`I'm already playing in <#${session.voiceChannelId}>. Join that channel to add music.`, 'WRONG_CHANNEL');
  }
  return userVoiceChannelId;
}
