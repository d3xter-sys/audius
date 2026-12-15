import type { LoopMode } from '../types.js';

export type AdvanceReason = 'ended' | 'skipped';

export interface QueueOptions {
  historyLimit?: number;
  maxSize?: number;
  random?: () => number;
}

/**
 * Pure queue + playback-history state machine for one guild.
 *
 * - `current` is the track being played.
 * - `upcoming` are tracks waiting to play, in order.
 * - `history` are tracks that already played, most recent last. "Previous" pops from it.
 *
 * No Discord, Lavalink or database code lives here, so every rule is unit-testable.
 */
export class MusicQueue<T> {
  private _current: T | null = null;
  private _upcoming: T[] = [];
  private _history: T[] = [];
  private _loop: LoopMode = 'off';

  private readonly historyLimit: number;
  private readonly maxSize: number;
  private readonly random: () => number;

  constructor(options: QueueOptions = {}) {
    this.historyLimit = options.historyLimit ?? 50;
    this.maxSize = options.maxSize ?? 500;
    this.random = options.random ?? Math.random;
  }

  get current(): T | null {
    return this._current;
  }

  get upcoming(): readonly T[] {
    return this._upcoming;
  }

  get history(): readonly T[] {
    return this._history;
  }

  get loop(): LoopMode {
    return this._loop;
  }

  set loop(mode: LoopMode) {
    this._loop = mode;
  }

  get size(): number {
    return this._upcoming.length;
  }

  get remainingCapacity(): number {
    return Math.max(0, this.maxSize - this._upcoming.length);
  }

  /** Appends tracks, truncating at capacity. Returns how many were actually added. */
  add(tracks: readonly T[]): number {
    const room = this.remainingCapacity;
    const accepted = tracks.slice(0, room);
    this._upcoming.push(...accepted);
    return accepted.length;
  }

  /**
   * Moves to the next track and returns it (or null when playback should end).
   * Handles loop modes and records the finished track in history.
   */
  advance(reason: AdvanceReason): T | null {
    const finished = this._current;
    if (finished !== null && reason === 'ended' && this._loop === 'track') {
      return finished;
    }
    if (finished !== null) {
      this.pushHistory(finished);
      if (this._loop === 'queue') this._upcoming.push(finished);
    }
    this._current = this._upcoming.shift() ?? null;
    return this._current;
  }

  /**
   * Steps back to the previously played track. The interrupted track is put back at
   * the front of the queue so "next" returns to it. Returns null if there is no history.
   */
  previous(): T | null {
    const prev = this._history.pop();
    if (prev === undefined) return null;
    if (this._loop === 'queue') {
      // The recycled copy of `prev` sits at the back of the queue; do not play it twice.
      const idx = this._upcoming.lastIndexOf(prev);
      if (idx >= 0) this._upcoming.splice(idx, 1);
    }
    if (this._current !== null) this._upcoming.unshift(this._current);
    this._current = prev;
    return prev;
  }

  /** Jumps to a 1-based position in `upcoming`. Skipped tracks go to history. */
  jumpTo(position: number): T | null {
    if (!Number.isInteger(position) || position < 1 || position > this._upcoming.length) return null;
    const skipped = this._upcoming.splice(0, position - 1);
    const target = this._upcoming.shift() as T;
    const finished = this._current;
    const passed = finished !== null ? [finished, ...skipped] : skipped;
    for (const track of passed) this.pushHistory(track);
    if (this._loop === 'queue') this._upcoming.push(...passed);
    this._current = target;
    return target;
  }

  /** Removes a 1-based position from `upcoming`. */
  remove(position: number): T | null {
    if (!Number.isInteger(position) || position < 1 || position > this._upcoming.length) return null;
    const [removed] = this._upcoming.splice(position - 1, 1);
    return removed ?? null;
  }

  shuffle(): void {
    for (let i = this._upcoming.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      const a = this._upcoming[i] as T;
      const b = this._upcoming[j] as T;
      this._upcoming[i] = b;
      this._upcoming[j] = a;
    }
  }

  /** Clears upcoming tracks only. Returns how many were removed. */
  clearUpcoming(): number {
    const n = this._upcoming.length;
    this._upcoming = [];
    return n;
  }

  /** Clears everything (used when a session stops). */
  reset(): void {
    this._current = null;
    this._upcoming = [];
    this._history = [];
  }

  private pushHistory(track: T): void {
    this._history.push(track);
    if (this._history.length > this.historyLimit) {
      this._history.splice(0, this._history.length - this.historyLimit);
    }
  }
}
