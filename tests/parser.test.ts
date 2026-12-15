import { describe, expect, it } from 'vitest';
import { parseCommand, parsePositiveInt } from '../src/commands/parser.js';
import { parseVolume } from '../src/commands/music/volume.js';
import { createCommandRegistry } from '../src/commands/index.js';

describe('parseCommand', () => {
  it('parses a bare command', () => {
    expect(parseCommand('!ping', '!')).toEqual({ name: 'ping', args: [], rawArgs: '' });
  });

  it('parses arguments and keeps raw text intact', () => {
    expect(parseCommand('!play  daft punk   one more time', '!')).toEqual({
      name: 'play',
      args: ['daft', 'punk', 'one', 'more', 'time'],
      rawArgs: 'daft punk   one more time',
    });
  });

  it('lowercases the command name only', () => {
    expect(parseCommand('!PLAY Hello', '!')?.name).toBe('play');
    expect(parseCommand('!PLAY Hello', '!')?.rawArgs).toBe('Hello');
  });

  it('ignores messages without the prefix or with a spaced prefix', () => {
    expect(parseCommand('play x', '!')).toBeNull();
    expect(parseCommand('! play x', '!')).toBeNull();
    expect(parseCommand(' !play x', '!')).toBeNull();
  });

  it('ignores punctuation-only and numeric "commands"', () => {
    expect(parseCommand('!!!', '!')).toBeNull();
    expect(parseCommand('!?', '!')).toBeNull();
    expect(parseCommand('!123', '!')).toBeNull();
    expect(parseCommand('!', '!')).toBeNull();
  });

  it('supports multi-character prefixes', () => {
    expect(parseCommand('au!play x', 'au!')?.name).toBe('play');
    expect(parseCommand('!play x', 'au!')).toBeNull();
  });

  it('handles multi-line arguments', () => {
    expect(parseCommand('!play a\nb', '!')?.rawArgs).toBe('a\nb');
  });
});

describe('parsePositiveInt', () => {
  it.each([
    ['3', 3],
    ['001', 1],
    ['999999', 999999],
  ])('accepts %s', (input, expected) => expect(parsePositiveInt(input)).toBe(expected));

  it.each(['0', '-1', '3.5', 'abc', '0x10', '', '1e3', '1234567', ' 3'])('rejects %j', (input) =>
    expect(parsePositiveInt(input)).toBeNull(),
  );

  it('rejects undefined', () => expect(parsePositiveInt(undefined)).toBeNull());
});

describe('parseVolume', () => {
  it.each([
    ['1', 1],
    ['50', 50],
    ['100', 100],
    ['75%', 75],
  ])('accepts %s', (input, expected) => expect(parseVolume(input)).toBe(expected));

  it.each(['0', '101', '-5', 'loud', '50.5', '', '1000', '%'])('rejects %j', (input) =>
    expect(parseVolume(input)).toBeNull(),
  );
});

describe('command registry', () => {
  const registry = createCommandRegistry();

  it('registers every required command', () => {
    for (const name of [
      'help', 'ping', 'totd', 'play', 'pause', 'resume', 'skip', 'previous', 'skipto',
      'stop', 'queue', 'loop', 'lyrics', 'syncedlyrics', 'volume',
    ]) {
      expect(registry.find(name), name).toBeDefined();
    }
  });

  it('resolves the required aliases', () => {
    expect(registry.find('p')?.name).toBe('play');
    expect(registry.find('q')?.name).toBe('queue');
    expect(registry.find('np')?.name).toBe('nowplaying');
    expect(registry.find('vol')?.name).toBe('volume');
    expect(registry.find('back')?.name).toBe('previous');
    expect(registry.find('PLAY')?.name).toBe('play');
  });

  it('returns undefined for unknown commands (silently ignored)', () => {
    expect(registry.find('definitelynotacommand')).toBeUndefined();
  });

  it('every command has a description and usage', () => {
    for (const c of registry.list()) {
      expect(c.description.length, c.name).toBeGreaterThan(5);
      expect(typeof c.usage, c.name).toBe("string");
    }
  });
});
