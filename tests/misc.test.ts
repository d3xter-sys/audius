import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ThoughtService } from '../src/thoughts/ThoughtService.js';
import { QUOTES } from '../src/thoughts/quotes.js';
import { CooldownGate, SerialQueue, AsyncMutex } from '../src/utils/mutex.js';
import { formatDuration, progressBar, truncate, clamp, pluralize } from '../src/utils/format.js';
import { mapWithConcurrency } from '../src/utils/async.js';
import { isDiscordGoneError, isUserError, UserError } from '../src/utils/errors.js';
import { SyncedLyricsView, SYNC_LEAD_MS, MIN_EDIT_INTERVAL_MS } from '../src/music/SyncedLyricsManager.js';
import { parseLrc } from '../src/integrations/lyrics/lrc.js';
import { makeTrack } from './helpers.js';

describe('ThoughtService', () => {
  it('has a healthy set of quotes with authors', () => {
    expect(QUOTES.length).toBeGreaterThanOrEqual(30);
    for (const q of QUOTES) {
      expect(q.text.length).toBeGreaterThan(10);
      expect(q.author.length).toBeGreaterThan(1);
    }
  });

  it('never repeats until every quote has been shown, and not across reshuffles', () => {
    const quotes = Array.from({ length: 6 }, (_, i) => ({ text: `quote ${i} text`, author: `A${i}` }));
    const svc = new ThoughtService(quotes, Math.random);
    let previous: string | null = null;
    for (let round = 0; round < 20; round++) {
      const seen = new Set<string>();
      for (let i = 0; i < quotes.length; i++) {
        const q = svc.next();
        expect(seen.has(q.text)).toBe(false);
        if (i === 0) expect(q.text).not.toBe(previous);
        seen.add(q.text);
        previous = q.text;
      }
      expect(seen.size).toBe(quotes.length);
    }
  });

  it('requires at least one quote', () => {
    expect(() => new ThoughtService([])).toThrow();
  });
});

describe('utilities', () => {
  it('formats durations', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(65_000)).toBe('1:05');
    expect(formatDuration(3_725_000)).toBe('1:02:05');
  });
  it('builds progress bars of constant width', () => {
    expect(progressBar(0, 100, 10)).toHaveLength(progressBar(100, 100, 10).length);
    expect(progressBar(50, 0, 10)).toHaveLength(progressBar(0, 100, 10).length);
  });
  it('truncates, clamps and pluralises', () => {
    expect(truncate('abcdef', 4)).toHaveLength(4);
    expect(truncate('abc', 4)).toBe('abc');
    expect(clamp(5, 1, 3)).toBe(3);
    expect(clamp(-5, 1, 3)).toBe(1);
    expect(pluralize(1, 'track')).toBe('1 track');
    expect(pluralize(2, 'track')).toBe('2 tracks');
  });
  it('mapWithConcurrency keeps order and bounds parallelism', async () => {
    let active = 0;
    let peak = 0;
    const out = await mapWithConcurrency([1, 2, 3, 4, 5, 6, 7, 8], 3, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14, 16]);
    expect(peak).toBeLessThanOrEqual(3);
  });
  it('classifies errors', () => {
    expect(isUserError(new UserError('x', 'X'))).toBe(true);
    expect(isUserError(new Error('x'))).toBe(false);
    expect(isDiscordGoneError({ code: 10008 })).toBe(true);
    expect(isDiscordGoneError({ code: 50001 })).toBe(true);
    expect(isDiscordGoneError(new Error('x'))).toBe(false);
  });
  it('CooldownGate blocks repeats inside the window only', () => {
    let t = 0;
    const gate = new CooldownGate(() => t);
    expect(gate.tryAcquire('a', 1000)).toBe(true);
    expect(gate.tryAcquire('a', 1000)).toBe(false);
    expect(gate.tryAcquire('b', 1000)).toBe(true);
    t = 1000;
    expect(gate.tryAcquire('a', 1000)).toBe(true);
  });
  it('AsyncMutex runs tasks one at a time in order', async () => {
    const mutex = new AsyncMutex();
    const log: string[] = [];
    await Promise.all(
      ['a', 'b', 'c'].map((name) =>
        mutex.runExclusive(async () => {
          log.push(`start ${name}`);
          await new Promise((r) => setTimeout(r, 3));
          log.push(`end ${name}`);
        }),
      ),
    );
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
  });
  it('AsyncMutex releases after a failure', async () => {
    const mutex = new AsyncMutex();
    await expect(mutex.runExclusive(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await expect(mutex.runExclusive(async () => 'ok')).resolves.toBe('ok');
  });
  it('SerialQueue keeps order and survives failures', async () => {
    const q = new SerialQueue();
    const log: number[] = [];
    const a = q.push(async () => { await new Promise((r) => setTimeout(r, 5)); log.push(1); throw new Error('x'); });
    const b = q.push(async () => { log.push(2); });
    await expect(a).rejects.toThrow();
    await b;
    expect(log).toEqual([1, 2]);
  });
});

describe('SyncedLyricsView', () => {
  function setup() {
    let position = 0;
    let now = 100_000;
    const track = makeTrack();
    const edits: string[] = [];
    const message = { edit: vi.fn(async (payload: { embeds: { data: { description?: string } }[] }) => { edits.push(payload.embeds[0]?.data.description ?? ''); }) };
    const session = { get current() { return track; }, getPositionMs: () => position } as never;
    const lines = parseLrc('[00:01.00]one\n[00:05.00]two\n[00:09.00]three');
    const view = new SyncedLyricsView({ message: message as never, session, trackId: track.id, lines, title: 't', artist: 'a', now: () => now });
    return { view, edits, message, setPosition: (p: number) => (position = p), advance: (ms: number) => (now += ms), track };
  }

  it('updates only when the line changes and respects the minimum edit interval', async () => {
    const { view, edits, setPosition, advance } = setup();
    await view.show();
    expect(edits).toHaveLength(1);
    await view.tick();
    expect(edits).toHaveLength(1); // same line: no edit
    setPosition(5000 - SYNC_LEAD_MS);
    advance(MIN_EDIT_INTERVAL_MS - 1);
    await view.tick();
    expect(edits).toHaveLength(1); // too soon
    advance(2);
    await view.tick();
    expect(edits).toHaveLength(2);
    expect(edits[1]).toContain('**two**');
  });

  it('stops when the track changes', async () => {
    const setupResult = setup();
    const { view, edits } = setupResult;
    const other = { current: makeTrack(), getPositionMs: () => 0 };
    const changed = new SyncedLyricsView({
      message: { edit: vi.fn(async () => undefined) } as never,
      session: other as never,
      trackId: 'old-track',
      lines: parseLrc('[00:01.00]x'),
      title: 't',
      artist: 'a',
    });
    await changed.tick();
    expect(changed.isStopped).toBe(true);
    void view; void edits;
  });

  it('stops quietly when the message was deleted', async () => {
    const track = makeTrack();
    const message = { edit: vi.fn(async () => { throw Object.assign(new Error('Unknown Message'), { code: 10008 }); }) };
    const onStop = vi.fn();
    const view = new SyncedLyricsView({
      message: message as never,
      session: { current: track, getPositionMs: () => 0 } as never,
      trackId: track.id,
      lines: parseLrc('[00:01.00]x'),
      title: 't',
      artist: 'a',
      onStop,
    });
    await view.show();
    expect(view.isStopped).toBe(true);
    expect(onStop).toHaveBeenCalled();
  });
});

describe('no slash commands', () => {
  function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const p = join(dir, name);
      return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
    });
  }
  const files = walk('src').filter((f) => !f.includes('generated'));

  it('uses no slash-command or application-command APIs', () => {
    const banned = [/SlashCommandBuilder/, /ContextMenuCommandBuilder/, /applicationCommands/i, /isChatInputCommand/, /isCommand\(\)/, /\.commands\.set\(/, /Routes\.application/, /REST\(/];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const re of banned) expect(re.test(text), `${file} matches ${re}`).toBe(false);
    }
  });

  it('contains no TODO/FIXME placeholders', () => {
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      expect(/\b(TODO|FIXME|XXX)\b/.test(text), file).toBe(false);
    }
  });
});
