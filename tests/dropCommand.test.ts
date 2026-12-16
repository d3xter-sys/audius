import { describe, expect, it, vi } from 'vitest';
import { dropCommand } from '../src/commands/general/drop.js';
import type { CommandContext } from '../src/commands/types.js';
import { UserError } from '../src/utils/errors.js';

function makeCtx(pick: { path: string; extension: string } | null) {
  const reply = vi.fn().mockResolvedValue(undefined);
  const ctx = {
    // Not in a server, so the Attach Files permission check is skipped.
    message: { inGuild: () => false },
    services: { drops: { next: vi.fn().mockResolvedValue(pick) } },
    reply,
  } as unknown as CommandContext;
  return { ctx, reply };
}

describe('!drop', () => {
  it('sends the picked picture under a generic file name', async () => {
    const { ctx, reply } = makeCtx({ path: '/data/drops/private-name.JPG', extension: '.jpg' });
    await dropCommand.execute(ctx);
    expect(reply).toHaveBeenCalledTimes(1);
    const [options] = reply.mock.calls[0] as [{ files: { name: string }[] }];
    expect(options.files).toHaveLength(1);
    expect(options.files[0]?.name).toBe('drop.jpg');
  });

  it('tells the user when there are no pictures yet', async () => {
    const { ctx, reply } = makeCtx(null);
    await expect(dropCommand.execute(ctx)).rejects.toBeInstanceOf(UserError);
    expect(reply).not.toHaveBeenCalled();
  });
});
