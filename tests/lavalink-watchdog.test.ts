import { describe, expect, it, vi } from 'vitest';
import { LavalinkService } from '../src/music/lavalink/LavalinkService.js';

/** Builds a LavalinkService without a real Discord client or Lavalink connection. */
function makeService(state: number) {
  const connect = vi.fn().mockResolvedValue(undefined);
  const node = { state, connect };
  const service = Object.create(LavalinkService.prototype) as LavalinkService;
  const fields = service as unknown as Record<string, unknown>;
  const nodes = new Map<string, unknown>([['main', node]]);
  fields['nodeName'] = 'main';
  fields['offlineChecks'] = 0;
  fields['shoukaku'] = { nodes };
  return { service, node, connect, nodes };
}

describe('Lavalink reconnect watchdog', () => {
  it('leaves a connected node alone', () => {
    const { service, connect } = makeService(1);
    expect(service.reconnectIfStuck()).toBe(false);
    expect(service.reconnectIfStuck()).toBe(false);
    expect(connect).not.toHaveBeenCalled();
  });

  it('leaves a node that is still connecting alone', () => {
    const { service, connect } = makeService(0);
    for (let i = 0; i < 5; i += 1) expect(service.reconnectIfStuck()).toBe(false);
    expect(connect).not.toHaveBeenCalled();
  });

  it('forces a reconnect once the node has been offline for two checks', () => {
    const { service, connect } = makeService(3);
    expect(service.reconnectIfStuck()).toBe(false);
    expect(connect).not.toHaveBeenCalled();
    expect(service.reconnectIfStuck()).toBe(true);
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it('also recovers a node stuck in the disconnecting state', () => {
    const { service, connect } = makeService(2);
    service.reconnectIfStuck();
    expect(service.reconnectIfStuck()).toBe(true);
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it('resets the counter when the node comes back', () => {
    const { service, node, connect } = makeService(3);
    service.reconnectIfStuck();
    node.state = 1;
    service.reconnectIfStuck();
    node.state = 3;
    expect(service.reconnectIfStuck()).toBe(false);
    expect(connect).not.toHaveBeenCalled();
  });

  it('does nothing when the node does not exist', () => {
    const { service, nodes } = makeService(3);
    nodes.clear();
    expect(service.reconnectIfStuck()).toBe(false);
  });
});
