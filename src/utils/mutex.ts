/**
 * Minimal FIFO async mutex. Every guild session owns one so that button presses,
 * commands and Lavalink events never interleave their state changes.
 */
export class AsyncMutex {
  private tail: Promise<void> = Promise.resolve();

  async runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const previous = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

/** Sequential task queue used for Discord message edits (keeps edits in order). */
export class SerialQueue {
  private tail: Promise<unknown> = Promise.resolve();

  push<T>(task: () => Promise<T>): Promise<T> {
    const run = this.tail.then(task, task);
    this.tail = run.catch(() => undefined);
    return run;
  }
}

/** Allows an action key at most once per window. Used to ignore button double-clicks. */
export class CooldownGate {
  private readonly last = new Map<string, number>();

  constructor(private readonly now: () => number = Date.now) {}

  /** Returns true when the action may proceed. */
  tryAcquire(key: string, windowMs: number): boolean {
    const t = this.now();
    const prev = this.last.get(key);
    if (prev !== undefined && t - prev < windowMs) return false;
    this.last.set(key, t);
    if (this.last.size > 5000) this.prune(t - 60_000);
    return true;
  }

  private prune(before: number): void {
    for (const [k, v] of this.last) if (v < before) this.last.delete(k);
  }
}
