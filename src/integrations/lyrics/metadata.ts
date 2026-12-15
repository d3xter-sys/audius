import type { QueueTrack } from '../../music/types.js';

export interface LyricsQuery {
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
}

const TITLE_NOISE = [
  /[([]\s*(?:official\s*)?(?:music\s*)?(?:video|audio|lyrics?|lyric video|visuali[sz]er|hd|4k|mv|m\/v)\s*[)\]]/gi,
  /[([]\s*(?:official|full)\s+[^)\]]*[)\]]/gi,
  /[([]\s*(?:feat|ft|featuring)\.?\s[^)\]]*[)\]]/gi,
  /\s*[|｜]\s*.*$/,
  /\s+(?:official\s+)?(?:music\s+)?video\s*$/i,
  /\s+lyrics?\s*$/i,
];

export function cleanTitle(title: string): string {
  let t = title;
  for (const re of TITLE_NOISE) t = t.replace(re, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

function cleanAuthor(author: string): string {
  return author
    .replace(/\s*-\s*topic$/i, '')
    .replace(/vevo$/i, '')
    .replace(/\s+official$/i, '')
    .trim();
}

/** Builds the best lyrics lookup for a queued track. */
export function lyricsQueryFor(track: QueueTrack): LyricsQuery {
  const durationSec = track.durationMs > 0 ? Math.round(track.durationMs / 1000) : undefined;

  if (track.spotifyId) {
    const primaryArtist = track.artist.split(',')[0]?.trim() ?? track.artist;
    return {
      title: track.title,
      artist: primaryArtist,
      ...(track.album ? { album: track.album } : {}),
      ...(durationSec ? { durationSec } : {}),
    };
  }

  const title = cleanTitle(track.title);
  const author = cleanAuthor(track.artist);
  const split = title.split(/\s+[-–—]\s+/);
  if (split.length >= 2) {
    const left = (split[0] as string).trim();
    const right = split.slice(1).join(' - ').trim();
    if (left.length > 0 && right.length > 0) {
      return { title: right, artist: left, ...(durationSec ? { durationSec } : {}) };
    }
  }
  return { title, artist: author, ...(durationSec ? { durationSec } : {}) };
}
