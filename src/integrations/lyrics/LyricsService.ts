import { UserError } from '../../utils/errors.js';
import type { QueueTrack } from '../../music/types.js';
import { LyricsProviderError, type LyricsResult } from './LrclibProvider.js';
import { lyricsQueryFor, type LyricsQuery } from './metadata.js';

export interface LyricsFinder {
  find(query: LyricsQuery): Promise<LyricsResult | null>;
}

export interface TrackLyrics {
  result: LyricsResult;
  /** Text for the standard lyrics view (always present when lyrics exist). */
  plain: string;
}

/** Looks up lyrics for queued tracks and turns provider outcomes into friendly errors. */
export class LyricsService {
  constructor(private readonly finder: LyricsFinder) {}

  async forTrack(track: QueueTrack): Promise<TrackLyrics> {
    const query = lyricsQueryFor(track);
    let result: LyricsResult | null;
    try {
      result = await this.finder.find(query);
    } catch (error) {
      if (error instanceof LyricsProviderError) {
        throw new UserError(`${error.message} Try again in a moment.`, 'LYRICS_UNAVAILABLE');
      }
      throw error;
    }
    if (!result) {
      throw new UserError(`No lyrics found for **${track.title}** by ${track.artist}.`, 'LYRICS_NOT_FOUND');
    }
    if (result.instrumental && !result.plain && !result.synced) {
      throw new UserError(`**${track.title}** is instrumental, so there are no lyrics.`, 'LYRICS_INSTRUMENTAL');
    }
    const plain = result.plain ?? result.synced?.map((l) => l.text).join('\n') ?? '';
    return { result, plain };
  }
}
