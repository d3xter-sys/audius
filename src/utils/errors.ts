/**
 * An error whose message is safe and useful to show to a Discord user.
 * Anything that is not a UserError is logged and replaced with a generic message.
 */
export class UserError extends Error {
  constructor(
    message: string,
    public readonly code: string = 'USER_ERROR',
  ) {
    super(message);
    this.name = 'UserError';
  }
}

export function isUserError(error: unknown): error is UserError {
  return error instanceof UserError;
}

/** Discord API error codes that mean "this interaction/message is gone". */
const GONE_CODES = new Set([10003, 10008, 10062, 40060, 50001, 50013]);

export function isDiscordGoneError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'number' && GONE_CODES.has(code);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
