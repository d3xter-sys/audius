export interface ParsedCommand {
  name: string;
  args: string[];
  rawArgs: string;
}

/**
 * Parses a message as a prefix command. Returns null when the message is not a command.
 *
 * Rules: the prefix must be the very first characters, directly followed by the command name
 * ("! play" is not a command), and the name must look like a command ("!!!" or "!?" are ignored).
 */
export function parseCommand(content: string, prefix: string): ParsedCommand | null {
  if (prefix.length === 0 || !content.startsWith(prefix)) return null;
  const rest = content.slice(prefix.length);
  const match = /^([A-Za-z][A-Za-z0-9_-]{0,31})(?:\s+([\s\S]*))?$/.exec(rest);
  if (!match) return null;
  const rawArgs = (match[2] ?? '').trim();
  return {
    name: (match[1] as string).toLowerCase(),
    rawArgs,
    args: rawArgs.length > 0 ? rawArgs.split(/\s+/) : [],
  };
}

/** Parses a strictly positive integer argument ("3"), rejecting "3.5", "-1", "abc", "0x10". */
export function parsePositiveInt(value: string | undefined): number | null {
  if (value === undefined || !/^\d{1,6}$/.test(value)) return null;
  const n = Number(value);
  return n >= 1 ? n : null;
}
