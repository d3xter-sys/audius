import { describe, expect, it } from 'vitest';
import { MusicQueue } from '../src/music/queue/MusicQueue.js';

const mk = (...names: string[]) => names;

function started(names: string[], loop: 'off' | 'track' | 'queue' = 'off') {
  const q = new MusicQueue<string>();
  q.loop = loop;
  q.add(names);
  q.advance('ended'); // start first track
  return q;
}

describe('MusicQueue basics', () => {
  it('adds tracks and starts with the first', () => {
    const q = started(mk('a', 'b', 'c'));
    expect(q.current).toBe('a');
    expect(q.upcoming).toEqual(['b', 'c']);
  });

  it('respects the maximum size', () => {
    const q = new MusicQueue<string>({ maxSize: 3 });
    expect(q.add(['a', 'b', 'c', 'd', 'e'])).toBe(3);
    expect(q.size).toBe(3);
    expect(q.add(['x'])).toBe(0);
  });

  it('advances and records history', () => {
    const q = started(mk('a', 'b', 'c'));
    expect(q.advance('ended')).toBe('b');
    expect(q.history).toEqual(['a']);
    expect(q.advance('skipped')).toBe('c');
    expect(q.history).toEqual(['a', 'b']);
    expect(q.advance('ended')).toBeNull();
    expect(q.current).toBeNull();
    expect(q.history).toEqual(['a', 'b', 'c']);
  });

  it('bounds history', () => {
    const q = new MusicQueue<number>({ historyLimit: 3 });
    q.add([1, 2, 3, 4, 5, 6]);
    for (let i = 0; i < 7; i++) q.advance('ended');
    expect(q.history).toEqual([4, 5, 6]);
  });
});

describe('loop behaviour', () => {
  it('track loop replays the same track on natural end without touching history', () => {
    const q = started(mk('a', 'b'), 'track');
    expect(q.advance('ended')).toBe('a');
    expect(q.advance('ended')).toBe('a');
    expect(q.history).toEqual([]);
    expect(q.upcoming).toEqual(['b']);
  });

  it('track loop still lets the user skip', () => {
    const q = started(mk('a', 'b'), 'track');
    expect(q.advance('skipped')).toBe('b');
    expect(q.history).toEqual(['a']);
  });

  it('queue loop recycles finished tracks to the back', () => {
    const q = started(mk('a', 'b', 'c'), 'queue');
    expect(q.advance('ended')).toBe('b');
    expect(q.advance('ended')).toBe('c');
    expect(q.advance('ended')).toBe('a');
    expect(q.upcoming).toEqual(['b', 'c']);
  });

  it('queue loop with a single track replays it', () => {
    const q = started(mk('a'), 'queue');
    expect(q.advance('ended')).toBe('a');
  });

  it('loop off ends the queue', () => {
    const q = started(mk('a'));
    expect(q.advance('ended')).toBeNull();
  });
});

describe('previous', () => {
  it('returns null when there is no history (start of playback)', () => {
    const q = started(mk('a', 'b'));
    expect(q.previous()).toBeNull();
    expect(q.current).toBe('a');
  });

  it('goes back and puts the interrupted track at the front of the queue', () => {
    const q = started(mk('a', 'b', 'c'));
    q.advance('ended'); // b
    expect(q.previous()).toBe('a');
    expect(q.current).toBe('a');
    expect(q.upcoming).toEqual(['b', 'c']);
    expect(q.history).toEqual([]);
  });

  it('walks back through history without looping forever', () => {
    const q = started(mk('a', 'b', 'c', 'd'));
    q.advance('ended');
    q.advance('ended');
    q.advance('ended'); // d
    expect(q.previous()).toBe('c');
    expect(q.previous()).toBe('b');
    expect(q.previous()).toBe('a');
    expect(q.previous()).toBeNull();
    expect(q.current).toBe('a');
    expect(q.upcoming).toEqual(['b', 'c', 'd']);
  });

  it('can replay the last track after the queue finished', () => {
    const q = started(mk('a'));
    q.advance('ended');
    expect(q.current).toBeNull();
    expect(q.previous()).toBe('a');
    expect(q.current).toBe('a');
  });

  it('does not duplicate the recycled copy in queue-loop mode', () => {
    const q = started(mk('a', 'b'), 'queue');
    q.advance('ended'); // b current, upcoming [a]
    expect(q.previous()).toBe('a');
    expect(q.current).toBe('a');
    expect(q.upcoming).toEqual(['b']);
  });
});

describe('jumpTo / remove / shuffle / clear', () => {
  it('jumps to a position and sends skipped tracks to history', () => {
    const q = started(mk('a', 'b', 'c', 'd'));
    expect(q.jumpTo(2)).toBe('c');
    expect(q.current).toBe('c');
    expect(q.upcoming).toEqual(['d']);
    expect(q.history).toEqual(['a', 'b']);
  });

  it('rejects invalid positions', () => {
    const q = started(mk('a', 'b'));
    expect(q.jumpTo(0)).toBeNull();
    expect(q.jumpTo(5)).toBeNull();
    expect(q.jumpTo(1.5)).toBeNull();
    expect(q.current).toBe('a');
  });

  it('removes by position', () => {
    const q = started(mk('a', 'b', 'c'));
    expect(q.remove(1)).toBe('b');
    expect(q.upcoming).toEqual(['c']);
    expect(q.remove(2)).toBeNull();
    expect(q.remove(0)).toBeNull();
  });

  it('shuffles upcoming only, deterministically with a seeded random', () => {
    let seed = 1;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const q = new MusicQueue<number>({ random });
    q.add([0, 1, 2, 3, 4, 5, 6, 7]);
    q.advance('ended');
    const before = [...q.upcoming];
    q.shuffle();
    expect([...q.upcoming].sort()).toEqual([...before].sort());
    expect(q.current).toBe(0);
  });

  it('clears upcoming but keeps the current track', () => {
    const q = started(mk('a', 'b', 'c'));
    expect(q.clearUpcoming()).toBe(2);
    expect(q.current).toBe('a');
    expect(q.size).toBe(0);
  });

  it('reset clears everything', () => {
    const q = started(mk('a', 'b'));
    q.advance('ended');
    q.reset();
    expect(q.current).toBeNull();
    expect(q.history).toEqual([]);
    expect(q.size).toBe(0);
  });
});
