import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DropService, MAX_DROP_BYTES } from '../src/drops/DropService.js';

describe('DropService', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'audius-drops-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const add = (name: string, size = 10) => writeFileSync(join(dir, name), Buffer.alloc(size, 1));

  it('returns null when the folder is empty or missing', async () => {
    expect(await new DropService(dir).next()).toBeNull();
    expect(await new DropService(join(dir, 'nope')).next()).toBeNull();
  });

  it('only picks pictures: no hidden files, other types, folders or oversized files', async () => {
    add('a.png');
    add('B.JPG');
    add('notes.txt');
    add('.hidden.png');
    add('huge.png', MAX_DROP_BYTES + 1);
    mkdirSync(join(dir, 'sub.png'));
    const service = new DropService(dir);
    const seen = new Set<string>();
    for (let i = 0; i < 6; i++) seen.add((await service.next())!.path);
    expect(seen).toEqual(new Set([join(dir, 'a.png'), join(dir, 'B.JPG')]));
  });

  it('reports a lower-case extension', async () => {
    add('Photo.JPG');
    expect((await new DropService(dir).next())!.extension).toBe('.jpg');
  });

  it('shows every picture once before repeating, and never the same one twice in a row', async () => {
    for (const n of ['1.png', '2.png', '3.png', '4.png']) add(n);
    const service = new DropService(dir);
    let previous = '';
    for (let round = 0; round < 5; round++) {
      const round1 = new Set<string>();
      for (let i = 0; i < 4; i++) {
        const pick = (await service.next())!.path;
        expect(pick).not.toBe(previous);
        previous = pick;
        round1.add(pick);
      }
      expect(round1.size).toBe(4);
    }
  });

  it('notices pictures added later without a restart', async () => {
    add('first.png');
    const service = new DropService(dir);
    expect((await service.next())!.path).toBe(join(dir, 'first.png'));
    add('second.gif');
    const seen = new Set<string>();
    for (let i = 0; i < 6; i++) seen.add((await service.next())!.path);
    expect(seen.has(join(dir, 'second.gif'))).toBe(true);
  });
});
