export interface LrcLine {
  timeMs: number;
  text: string;
}

const TIMESTAMP = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET_TAG = /^\[offset:\s*([+-]?\d+)\s*\]$/i;

function toMs(min: string, sec: string, frac: string | undefined): number {
  const fraction = frac ? Number(frac.padEnd(3, '0').slice(0, 3)) : 0;
  return Number(min) * 60_000 + Number(sec) * 1000 + fraction;
}

/**
 * Parses LRC text. Supports multiple timestamps per line and the `[offset:]` tag.
 * Metadata tags ([ar:], [ti:], ...) are ignored. Result is sorted by time.
 */
export function parseLrc(input: string): LrcLine[] {
  const lines: LrcLine[] = [];
  let offsetMs = 0;

  for (const rawLine of input.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0) continue;

    const offset = OFFSET_TAG.exec(line);
    if (offset) {
      offsetMs = Number(offset[1]);
      continue;
    }

    const stamps: number[] = [];
    let lastIndex = 0;
    TIMESTAMP.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = TIMESTAMP.exec(line)) !== null) {
      if (m.index !== lastIndex) break; // timestamps must lead the line
      stamps.push(toMs(m[1] as string, m[2] as string, m[3]));
      lastIndex = TIMESTAMP.lastIndex;
    }
    if (stamps.length === 0) continue;
    const text = line.slice(lastIndex).trim();
    for (const t of stamps) lines.push({ timeMs: Math.max(0, t - offsetMs), text });
  }

  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

/** Index of the line being sung at `positionMs`, or -1 before the first line. */
export function findCurrentLineIndex(lines: readonly LrcLine[], positionMs: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let answer = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((lines[mid] as LrcLine).timeMs <= positionMs) {
      answer = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return answer;
}

export function lrcToPlain(lines: readonly LrcLine[]): string {
  return lines.map((l) => l.text).join('\n');
}

function stamp(ms: number): string {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export interface WindowOptions {
  before?: number;
  after?: number;
}

/**
 * Renders the lines around the current one with timestamps. The current line is bold and marked.
 * Empty lyric lines (instrumental breaks) are shown as "♪".
 */
export function renderSyncedWindow(lines: readonly LrcLine[], currentIndex: number, options: WindowOptions = {}): string {
  const before = options.before ?? 2;
  const after = options.after ?? 5;
  if (lines.length === 0) return '';

  // Before the first line: show the upcoming lines with no highlight.
  const anchor = currentIndex < 0 ? 0 : currentIndex;
  const start = currentIndex < 0 ? 0 : Math.max(0, anchor - before);
  const end = Math.min(lines.length - 1, (currentIndex < 0 ? before + after : anchor + after));

  const out: string[] = [];
  for (let i = start; i <= end; i++) {
    const line = lines[i] as LrcLine;
    const text = line.text.length > 0 ? line.text : '♪';
    const label = `\`${stamp(line.timeMs)}\``;
    out.push(i === currentIndex ? `${label} ▸ **${text}**` : `${label} ${text}`);
  }
  return out.join('\n');
}
