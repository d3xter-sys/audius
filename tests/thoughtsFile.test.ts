import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ThoughtService } from '../src/thoughts/ThoughtService.js';
import { fileQuoteProvider, parseQuotes } from '../src/thoughts/quoteFile.js';

const FALLBACK = [{ text: 'Built-in quote for tests', author: 'Built-in' }];

describe('parseQuotes', () => {
  it('reads "text | author" lines and ignores comments and blank lines', () => {
    const { quotes, skipped } = parseQuotes('# heading\n\nMusic is life. | Someone\r\nNo author on this one\n');
    expect(quotes).toEqual([
      { text: 'Music is life.', author: 'Someone' },
      { text: 'No author on this one', author: 'Unknown' },
    ]);
    expect(skipped).toBe(0);
  });

  it('splits on the last separator so a quote may contain a pipe', () => {
    expect(parseQuotes('A | B is a pipe | Author').quotes).toEqual([{ text: 'A | B is a pipe', author: 'Author' }]);
  });

  it('skips lines that are too short or too long', () => {
    const { quotes, skipped } = parseQuotes(`hi | x\n${'a'.repeat(401)} | x\nThis one is fine | y`);
    expect(quotes).toEqual([{ text: 'This one is fine', author: 'y' }]);
    expect(skipped).toBe(2);
  });
});

describe('fileQuoteProvider', () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'audius-thoughts-'));
    file = join(dir, 'thoughts.txt');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('uses the built-in quotes when the file is missing', () => {
    expect(fileQuoteProvider(file, FALLBACK)()).toBe(FALLBACK);
  });

  it('uses the built-in quotes when the file has no valid line', () => {
    writeFileSync(file, '# nothing here\n\n');
    expect(fileQuoteProvider(file, FALLBACK)()).toBe(FALLBACK);
  });

  it('loads the file, caches it, and reloads after it changes', () => {
    writeFileSync(file, 'First quote here | One\n');
    const provider = fileQuoteProvider(file, FALLBACK);
    const first = provider();
    expect(first).toEqual([{ text: 'First quote here', author: 'One' }]);
    expect(provider()).toBe(first);

    writeFileSync(file, 'First quote here | One\nSecond quote here | Two\n');
    const later = new Date(Date.now() + 5000);
    utimesSync(file, later, later);
    expect(provider()).toHaveLength(2);
  });

  it('falls back again if the file is deleted', () => {
    writeFileSync(file, 'First quote here | One\n');
    const provider = fileQuoteProvider(file, FALLBACK);
    expect(provider()).toHaveLength(1);
    rmSync(file);
    expect(provider()).toBe(FALLBACK);
  });
});

describe('ThoughtService with a changing source', () => {
  it('starts a fresh deck when the list changes', () => {
    let list = [{ text: 'quote number one', author: 'A' }];
    const service = new ThoughtService(() => list, Math.random);
    expect(service.next().text).toBe('quote number one');
    list = [{ text: 'quote number two', author: 'B' }];
    expect(service.next().text).toBe('quote number two');
  });
});
