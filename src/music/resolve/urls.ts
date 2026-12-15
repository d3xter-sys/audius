export type ParsedInput =
  | { type: 'youtube-video'; id: string; url: string }
  | { type: 'youtube-playlist'; listId: string; url: string }
  | { type: 'spotify'; kind: 'track' | 'album' | 'playlist'; id: string }
  | { type: 'unsupported-url'; host: string }
  | { type: 'text'; query: string };

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
const YT_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
]);

function stripWrapping(input: string): string {
  let s = input.trim();
  if (s.startsWith('<') && s.endsWith('>')) s = s.slice(1, -1).trim();
  return s;
}

function parseSpotifyUri(s: string): ParsedInput | null {
  const m = /^spotify:(track|album|playlist):([A-Za-z0-9]+)$/i.exec(s);
  if (!m) return null;
  const id = m[2] as string;
  if (!SPOTIFY_ID.test(id)) return null;
  return { type: 'spotify', kind: (m[1] as string).toLowerCase() as 'track' | 'album' | 'playlist', id };
}

/**
 * Classifies what the user typed after the command. Never throws.
 * A `watch?v=ID&list=...` link plays only that video; a pure `playlist?list=...` link loads the playlist.
 */
export function parseInput(raw: string): ParsedInput {
  const input = stripWrapping(raw);
  if (input.length === 0) return { type: 'text', query: '' };

  const uri = parseSpotifyUri(input);
  if (uri) return uri;

  if (!/^https?:\/\//i.test(input)) return { type: 'text', query: input };

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return { type: 'text', query: input };
  }
  const host = url.hostname.toLowerCase();

  if (host === 'open.spotify.com' || host === 'play.spotify.com') {
    const parts = url.pathname.split('/').filter(Boolean);
    // Optional locale prefix: /intl-de/track/ID, and optional /embed/.
    const filtered = parts.filter((p) => !/^intl-[a-z-]+$/i.test(p) && p !== 'embed');
    const kind = filtered[0]?.toLowerCase();
    const id = filtered[1];
    if ((kind === 'track' || kind === 'album' || kind === 'playlist') && id && SPOTIFY_ID.test(id)) {
      return { type: 'spotify', kind, id };
    }
    return { type: 'unsupported-url', host };
  }

  if (YT_HOSTS.has(host)) {
    const normalised = (id: string) => `https://www.youtube.com/watch?v=${id}`;
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0];
      if (id && YT_ID.test(id)) return { type: 'youtube-video', id, url: normalised(id) };
      return { type: 'unsupported-url', host };
    }
    const parts = url.pathname.split('/').filter(Boolean);
    const first = parts[0]?.toLowerCase();
    const v = url.searchParams.get('v');
    if (first === 'watch' && v && YT_ID.test(v)) return { type: 'youtube-video', id: v, url: normalised(v) };
    if ((first === 'shorts' || first === 'live' || first === 'embed' || first === 'v') && parts[1] && YT_ID.test(parts[1])) {
      return { type: 'youtube-video', id: parts[1], url: normalised(parts[1]) };
    }
    const list = url.searchParams.get('list');
    if (first === 'playlist' && list && /^[A-Za-z0-9_-]{10,64}$/.test(list)) {
      return { type: 'youtube-playlist', listId: list, url: `https://www.youtube.com/playlist?list=${list}` };
    }
    return { type: 'unsupported-url', host };
  }

  return { type: 'unsupported-url', host };
}
