import { statSync, readFileSync } from 'node:fs';
import { childLogger } from '../logging/logger.js';
import { QUOTES, type Quote } from './quotes.js';

const log = childLogger('thoughts');

const MAX_QUOTES = 2000;
const MIN_TEXT = 5;
const MAX_TEXT = 400;
const MAX_AUTHOR = 80;

/**
 * Parses the thoughts file. One quote per line: `Quote text | Author`.
 * Blank lines and lines starting with `#` are ignored. A line without ` | ` gets the author "Unknown".
 * Lines that are too short or too long are skipped and counted.
 */
export function parseQuotes(content: string): { quotes: Quote[]; skipped: number } {
  const quotes: Quote[] = [];
  let skipped = 0;
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const sep = line.lastIndexOf(' | ');
    const text = (sep === -1 ? line : line.slice(0, sep)).trim();
    const author = (sep === -1 ? '' : line.slice(sep + 3)).trim() || 'Unknown';
    if (text.length < MIN_TEXT || text.length > MAX_TEXT || author.length > MAX_AUTHOR) {
      skipped += 1;
      continue;
    }
    quotes.push({ text, author });
    if (quotes.length >= MAX_QUOTES) break;
  }
  return { quotes, skipped };
}

/**
 * Returns a function that always gives the current quotes. The file is re-read whenever its modified time or
 * size changes, so edits go live without a restart. If the file is missing, unreadable or has no valid line,
 * the built-in quotes are used. It never throws.
 */
export function fileQuoteProvider(path: string, fallback: readonly Quote[] = QUOTES): () => readonly Quote[] {
  let current: readonly Quote[] = fallback;
  let signature = '';

  return () => {
    let next: string;
    try {
      const stat = statSync(path);
      next = `${stat.mtimeMs}:${stat.size}`;
    } catch {
      next = 'missing';
    }
    if (next === signature) return current;
    signature = next;

    if (next === 'missing') {
      log.info({ path }, 'Thoughts file not found, using the built-in quotes');
      current = fallback;
      return current;
    }
    try {
      const { quotes, skipped } = parseQuotes(readFileSync(path, 'utf8'));
      if (skipped > 0) log.warn({ path, skipped }, 'Some lines in the thoughts file were skipped (too short or too long)');
      if (quotes.length === 0) {
        log.warn({ path }, 'The thoughts file has no valid quotes, using the built-in quotes');
        current = fallback;
      } else {
        log.info({ path, count: quotes.length }, 'Loaded thoughts from file');
        current = quotes;
      }
    } catch (error) {
      log.warn({ path, err: error instanceof Error ? error.message : String(error) }, 'Could not read the thoughts file, using the built-in quotes');
      current = fallback;
    }
    return current;
  };
}
