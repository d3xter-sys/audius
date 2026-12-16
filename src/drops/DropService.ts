import { readdir, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { childLogger } from '../logging/logger.js';

const log = childLogger('drops');

/** Picture types that can be dropped. */
export const DROP_EXTENSIONS: ReadonlySet<string> = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);

/** Stay under Discord's smallest upload limit (10 MiB) with some headroom. */
export const MAX_DROP_BYTES = 8 * 1024 * 1024;

const MAX_FILES = 5000;

export interface DropPick {
  path: string;
  /** Lower-case extension including the dot, for example ".jpg". */
  extension: string;
}

/**
 * Picks a random picture from a folder. The folder is read on every call, so pictures added or removed
 * later are noticed straight away. Every picture is shown once before any repeats, and the same one is
 * never shown twice in a row when there is a choice.
 */
export class DropService {
  private deck: string[] = [];
  private deckKey = '';
  private last: string | null = null;

  constructor(
    private readonly dir: string,
    private readonly random: () => number = Math.random,
  ) {}

  async next(): Promise<DropPick | null> {
    const files = await this.list();
    if (files.length === 0) return null;

    const key = files.join('\n');
    if (this.deck.length === 0 || key !== this.deckKey) this.refill(files, key);

    const name = this.deck.pop() as string;
    this.last = name;
    return { path: join(this.dir, name), extension: extname(name).toLowerCase() };
  }

  /** Names of usable pictures: images only, no hidden files, small enough to upload. */
  private async list(): Promise<string[]> {
    let entries;
    try {
      entries = await readdir(this.dir, { withFileTypes: true });
    } catch {
      return [];
    }
    const names: string[] = [];
    let tooBig = 0;
    for (const entry of entries) {
      if (names.length >= MAX_FILES) break;
      if (!entry.isFile() || entry.name.startsWith('.')) continue;
      if (!DROP_EXTENSIONS.has(extname(entry.name).toLowerCase())) continue;
      try {
        const info = await stat(join(this.dir, entry.name));
        if (info.size > MAX_DROP_BYTES) {
          tooBig += 1;
          continue;
        }
      } catch {
        continue;
      }
      names.push(entry.name);
    }
    if (tooBig > 0) log.debug({ tooBig }, 'Skipped pictures larger than the upload limit');
    return names.sort();
  }

  private refill(files: string[], key: string): void {
    const deck = [...files];
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j] as string, deck[i] as string];
    }
    // The deck is drawn from the end; do not start with the picture that was just shown.
    if (this.last && deck.length > 1 && deck[deck.length - 1] === this.last) {
      const swap = deck.length - 2;
      [deck[deck.length - 1], deck[swap]] = [deck[swap] as string, deck[deck.length - 1] as string];
    }
    this.deck = deck;
    this.deckKey = key;
  }
}
