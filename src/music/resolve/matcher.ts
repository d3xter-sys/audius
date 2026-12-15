import type { LavalinkTrack } from '../lavalink/LavalinkService.js';

/** Metadata describing the track the user actually asked for (usually from Spotify). */
export interface TrackMeta {
  title: string;
  artists: string[];
  album?: string;
  durationMs: number;
}

export interface MatchScore {
  track: LavalinkTrack;
  score: number;
  titleCoverage: number;
  artistCoverage: number;
  durationDeltaMs: number;
  rejected: boolean;
  reasons: string[];
}

/** Words that mean "a different recording" when present in the result but not in the request. */
const UNWANTED = new Set([
  'live',
  'cover',
  'covers',
  'remix',
  'karaoke',
  'instrumental',
  'slowed',
  'reverb',
  'sped',
  'nightcore',
  '8d',
  'acoustic',
  'reaction',
  'tutorial',
  'mashup',
  'parody',
  'lesson',
  'medley',
  'bootleg',
]);

/** Words that decorate titles without being part of the song name. */
const NOISE_PHRASES: RegExp[] = [
  /\bofficial\s+(?:music\s+)?(?:video|audio|lyric\s+video|visuali[sz]er)\b/g,
  /\bfull\s+(?:song|video|audio)\b/g,
  /\blyrics?\s+video\b/g,
  /\blyrics?\b/g,
  /\bvisuali[sz]er\b/g,
  /\bvideo\s+oficial\b/g,
  /\baudio\b/g,
  /\bhd\b/g,
  /\b4k\b/g,
  /\bremaster(?:ed)?(?:\s+\d{4})?\b/g,
  /\b(?:feat|ft|featuring)\b\.?/g,
  /\bprovided\s+to\s+youtube\b/g,
];

export const MIN_ACCEPT_SCORE = 0.65;

export function normalizeText(input: string): string {
  let s = input
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[_]/g, ' ');
  for (const re of NOISE_PHRASES) s = s.replace(re, ' ');
  s = s.replace(/[^\p{L}\p{N}\s]/gu, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

export function tokenize(input: string): string[] {
  const n = normalizeText(input);
  return n.length === 0 ? [] : n.split(' ');
}

function coverage(needle: string[], haystack: Set<string>): number {
  if (needle.length === 0) return 0;
  let hit = 0;
  for (const t of needle) if (haystack.has(t)) hit += 1;
  return hit / needle.length;
}

/** Removes a trailing " - Remastered 2011" / "- Single Version" style suffix and "(feat. X)" credits. */
function cleanSpotifyTitle(title: string): string {
  return title
    .replace(/\s+-\s+(?:\d{4}\s+)?(?:remaster(?:ed)?|single version|radio edit|mono|stereo).*$/i, '')
    .replace(/[([]\s*(?:feat|ft|featuring|with)\.?\s[^)\]]*[)\]]/gi, '')
    .trim();
}

function durationScore(deltaMs: number, maxDeltaMs: number): number {
  if (deltaMs <= 3000) return 1;
  if (deltaMs <= 6000) return 0.8;
  if (deltaMs > maxDeltaMs) return 0;
  const span = Math.max(1, maxDeltaMs - 6000);
  return 0.8 - 0.5 * ((deltaMs - 6000) / span);
}

export function scoreCandidate(meta: TrackMeta, candidate: LavalinkTrack): MatchScore {
  const reasons: string[] = [];
  const titleTokens = tokenize(cleanSpotifyTitle(meta.title));
  const metaTokenSet = new Set([...titleTokens, ...tokenize(meta.album ?? '')]);
  const candTitleTokens = new Set(tokenize(candidate.title));
  const authorTokens = new Set(tokenize(candidate.author.replace(/\s*-\s*topic$/i, '')));
  const combined = new Set([...candTitleTokens, ...authorTokens]);

  const titleCoverage = coverage(titleTokens, candTitleTokens);

  let artistCoverage = 0;
  meta.artists.slice(0, 3).forEach((artist, index) => {
    const c = coverage(tokenize(artist), combined);
    artistCoverage = Math.max(artistCoverage, index === 0 ? c : c * 0.8);
  });
  const isTopic = /-\s*topic$/i.test(candidate.author.trim());
  if (isTopic && artistCoverage > 0) artistCoverage = Math.max(artistCoverage, 0.95);

  const deltaMs = Math.abs(candidate.lengthMs - meta.durationMs);
  const maxDelta = Math.max(12_000, meta.durationMs * 0.06);
  const dScore = durationScore(deltaMs, maxDelta);

  let penalty = 0;
  for (const token of candTitleTokens) {
    if (UNWANTED.has(token) && !metaTokenSet.has(token)) {
      penalty += 0.25;
      reasons.push(`contains "${token}"`);
    }
  }
  penalty = Math.min(0.5, penalty);

  let rejected = false;
  if (candidate.isStream) {
    rejected = true;
    reasons.push('live stream');
  }
  if (dScore === 0) {
    rejected = true;
    reasons.push(`duration differs by ${Math.round(deltaMs / 1000)}s`);
  }

  const score = Math.max(0, 0.45 * titleCoverage + 0.25 * artistCoverage + 0.3 * dScore - penalty);
  return { track: candidate, score, titleCoverage, artistCoverage, durationDeltaMs: deltaMs, rejected, reasons };
}

export function isAcceptable(m: MatchScore): boolean {
  return !m.rejected && m.score >= MIN_ACCEPT_SCORE && m.titleCoverage >= 0.6 && m.artistCoverage >= 0.5;
}

export function rankCandidates(meta: TrackMeta, candidates: readonly LavalinkTrack[]): MatchScore[] {
  const seen = new Set<string>();
  const scored: MatchScore[] = [];
  for (const c of candidates) {
    if (seen.has(c.identifier)) continue;
    seen.add(c.identifier);
    scored.push(scoreCandidate(meta, c));
  }
  return scored.sort((a, b) => b.score - a.score);
}

/** Returns the best acceptable candidate, or null when nothing reasonably matches. */
export function pickBestMatch(meta: TrackMeta, candidates: readonly LavalinkTrack[]): MatchScore | null {
  const best = rankCandidates(meta, candidates).find(isAcceptable);
  return best ?? null;
}
