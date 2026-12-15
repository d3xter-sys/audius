import { describe, expect, it } from 'vitest';
import { UserError } from '../src/utils/errors.js';
import { makeSession, makeTrack, settle } from './helpers.js';

describe('GuildSession playback', () => {
  it('starts playing the first enqueued track and queues the rest', async () => {
    const { session, player, log } = makeSession();
    const [a, b] = [makeTrack(), makeTrack()];
    const first = await session.enqueue([a]);
    expect(first).toMatchObject({ added: 1, startedPlaying: true, position: 0 });
    expect(player.played).toEqual([a.encoded]);
    expect(log.starts).toEqual([a]);

    const second = await session.enqueue([b]);
    expect(second).toMatchObject({ added: 1, startedPlaying: false, position: 1 });
    expect(player.played).toEqual([a.encoded]);
  });

  it('advances when a track finishes and finishes the queue at the end', async () => {
    const { session, player, log } = makeSession();
    const [a, b] = [makeTrack(), makeTrack()];
    await session.enqueue([a, b]);

    player.finish();
    await settle();
    expect(session.current).toEqual(b);
    expect(log.ends[0]?.outcome.type).toBe('COMPLETED');

    player.finish();
    await settle();
    expect(session.current).toBeNull();
    expect(log.finished).toBe(1);
    expect(log.ends[1]?.outcome.type).toBe('COMPLETED');
  });

  it('ignores stale track-end events from a replaced track', async () => {
    const { session, player } = makeSession();
    const [a, b, c] = [makeTrack(), makeTrack(), makeTrack()];
    await session.enqueue([a, b, c]);
    const staleGeneration = player.generation;
    await session.skip(); // now playing b
    player.finishWithGeneration(staleGeneration); // old "finished" arrives late
    await settle();
    expect(session.current).toEqual(b);
  });

  it('skip moves to the next track and records SKIPPED with listened time', async () => {
    let now = 1_000;
    const { session, log } = makeSession({ now: () => now });
    const [a, b] = [makeTrack(), makeTrack()];
    await session.enqueue([a, b]);
    now += 30_000;
    const next = await session.skip();
    expect(next).toEqual(b);
    expect(log.ends[0]).toMatchObject({ track: a, outcome: { type: 'SKIPPED', listenedMs: 30_000 } });
  });

  it('does not count paused time as listening time', async () => {
    let now = 0;
    const { session, log } = makeSession({ now: () => now });
    const [a, b] = [makeTrack(), makeTrack()];
    await session.enqueue([a, b]);
    now += 10_000;
    await session.pause();
    now += 60_000; // paused for a minute
    await session.resume();
    now += 5_000;
    await session.skip();
    expect(log.ends[0]?.outcome.listenedMs).toBe(15_000);
  });

  it('skipping the last track finishes the queue', async () => {
    const { session, log } = makeSession();
    await session.enqueue([makeTrack()]);
    expect(await session.skip()).toBeNull();
    expect(log.finished).toBe(1);
  });

  it('skip with nothing playing is a friendly error', async () => {
    const { session } = makeSession();
    await expect(session.skip()).rejects.toBeInstanceOf(UserError);
  });

  it('previous replays history and errors at the start', async () => {
    const { session, player } = makeSession();
    const [a, b] = [makeTrack(), makeTrack()];
    await session.enqueue([a, b]);
    await expect(session.previous()).rejects.toMatchObject({ code: 'NO_HISTORY' });
    await session.skip();
    expect(session.current).toEqual(b);
    const prev = await session.previous();
    expect(prev).toEqual(a);
    expect(session.current).toEqual(a);
    expect(session.upcoming).toEqual([b]);
    expect(player.played.at(-1)).toBe(a.encoded);
  });

  it('skipTo validates positions and jumps', async () => {
    const { session } = makeSession();
    const tracks = [makeTrack(), makeTrack(), makeTrack(), makeTrack()];
    await session.enqueue(tracks);
    await expect(session.skipTo(0)).rejects.toMatchObject({ code: 'BAD_POSITION' });
    await expect(session.skipTo(9)).rejects.toMatchObject({ code: 'BAD_POSITION' });
    const target = await session.skipTo(2);
    expect(target).toEqual(tracks[2]);
    expect(session.upcoming).toEqual([tracks[3]]);
  });

  it('pause and resume update state and reject invalid transitions', async () => {
    const { session, player } = makeSession();
    await expect(session.pause()).rejects.toMatchObject({ code: 'NOT_PLAYING' });
    await session.enqueue([makeTrack()]);
    await session.pause();
    expect(session.paused).toBe(true);
    expect(player.paused).toBe(true);
    await expect(session.pause()).rejects.toMatchObject({ code: 'ALREADY_PAUSED' });
    await session.resume();
    expect(session.paused).toBe(false);
    await expect(session.resume()).rejects.toMatchObject({ code: 'NOT_PAUSED' });
  });

  it('stop clears the queue, destroys the player and ends the session', async () => {
    const { session, player, log } = makeSession();
    await session.enqueue([makeTrack(), makeTrack()]);
    await session.stop();
    expect(player.destroyed).toBe(true);
    expect(session.isEnded).toBe(true);
    expect(session.upcoming).toEqual([]);
    expect(log.sessionEnds).toEqual(['stopped']);
    expect(log.ends[0]?.outcome.type).toBe('STOPPED');
    await expect(session.enqueue([makeTrack()])).rejects.toMatchObject({ code: 'SESSION_ENDED' });
  });

  it('stop is idempotent', async () => {
    const { session, log } = makeSession();
    await session.enqueue([makeTrack()]);
    await session.stop();
    await session.stop();
    expect(log.sessionEnds).toHaveLength(1);
  });
});

describe('volume and loop', () => {
  it('clamps volume, applies it to the player and notifies settings hook', async () => {
    const { session, player, log } = makeSession();
    await session.setVolume(55);
    expect(session.volume).toBe(55);
    expect(player.volume).toBe(55);
    await session.setVolume(500);
    expect(session.volume).toBe(100);
    await session.setVolume(-5);
    expect(session.volume).toBe(1);
    expect(log.settingsChanges).toBe(3);
  });

  it('loop track replays the same track when it finishes', async () => {
    const { session, player } = makeSession();
    const [a, b] = [makeTrack(), makeTrack()];
    await session.enqueue([a, b]);
    await session.setLoop('track');
    player.finish();
    await settle();
    expect(session.current).toEqual(a);
    expect(player.played).toEqual([a.encoded, a.encoded]);
  });

  it('loop queue cycles through all tracks', async () => {
    const { session, player } = makeSession();
    const [a, b] = [makeTrack(), makeTrack()];
    await session.enqueue([a, b]);
    await session.setLoop('queue');
    player.finish();
    await settle();
    expect(session.current).toEqual(b);
    player.finish();
    await settle();
    expect(session.current).toEqual(a);
  });
});

describe('queue management through the session', () => {
  it('shuffle needs at least two upcoming tracks', async () => {
    const { session } = makeSession();
    await session.enqueue([makeTrack(), makeTrack()]);
    await expect(session.shuffle()).rejects.toMatchObject({ code: 'TOO_FEW' });
  });

  it('removes and clears', async () => {
    const { session } = makeSession();
    const tracks = [makeTrack(), makeTrack(), makeTrack(), makeTrack()];
    await session.enqueue(tracks);
    expect(await session.remove(1)).toEqual(tracks[1]);
    await expect(session.remove(10)).rejects.toMatchObject({ code: 'BAD_POSITION' });
    expect(await session.clearUpcoming()).toBe(2);
    await expect(session.clearUpcoming()).rejects.toMatchObject({ code: 'QUEUE_EMPTY' });
  });

  it('reports a full queue', async () => {
    const { session } = makeSession({ maxQueueSize: 2 });
    await session.enqueue([makeTrack(), makeTrack(), makeTrack()]);
    const result = await session.enqueue([makeTrack(), makeTrack()]);
    expect(result.added).toBe(1);
    expect(result.dropped).toBe(1);
    await expect(session.enqueue([makeTrack()])).rejects.toMatchObject({ code: 'QUEUE_FULL' });
  });
});

describe('failure handling', () => {
  it('skips a track that fails to load and continues', async () => {
    const { session, player, log } = makeSession();
    const [a, b] = [makeTrack(), makeTrack()];
    await session.enqueue([a, b]);
    player.listener?.onTrackEnd('loadFailed', player.generation);
    await settle();
    expect(session.current).toEqual(b);
    expect(log.ends[0]?.outcome).toMatchObject({ type: 'ERROR', errorCode: 'LOAD_FAILED' });
    expect(log.notices.length).toBe(1);
  });

  it('retries a track that fails to load before skipping it', async () => {
    const { session, player, log } = makeSession({ playbackRetries: 2 });
    const [a, b] = [makeTrack(), makeTrack()];
    await session.enqueue([a, b]);
    player.listener?.onTrackEnd('loadFailed', player.generation);
    await settle();
    expect(session.current).toEqual(a);
    expect(player.played).toEqual([a.encoded, a.encoded]);
    expect(log.notices.length).toBe(0);
    player.listener?.onTrackEnd('loadFailed', player.generation);
    await settle();
    player.listener?.onTrackEnd('loadFailed', player.generation);
    await settle();
    expect(session.current).toEqual(b);
    expect(log.notices.length).toBe(1);
    expect(log.ends[0]?.outcome).toMatchObject({ type: 'ERROR', errorCode: 'LOAD_FAILED' });
  });

  it('skips tracks that throw on play and keeps going', async () => {
    const { session, player, log } = makeSession();
    const [a, b] = [makeTrack(), makeTrack()];
    player.failNextPlay = true;
    await session.enqueue([a, b]);
    expect(session.current).toEqual(b);
    expect(player.played).toEqual([b.encoded]);
    expect(log.ends[0]?.outcome).toMatchObject({ type: 'ERROR', errorCode: 'PLAY_FAILED' });
  });

  it('gives up after several consecutive failures instead of looping forever', async () => {
    const { session, player, log } = makeSession();
    player.failAllPlays = true;
    await session.enqueue([makeTrack(), makeTrack(), makeTrack(), makeTrack(), makeTrack()]);
    expect(session.isEnded).toBe(true);
    expect(log.sessionEnds).toEqual(['error']);
    expect(player.played).toEqual([]);
  });

  it('track exceptions skip to the next track', async () => {
    const { session, player } = makeSession();
    const [a, b] = [makeTrack(), makeTrack()];
    await session.enqueue([a, b]);
    session.onTrackException('boom', player.generation);
    await settle();
    expect(session.current).toEqual(b);
  });

  it('a voice disconnect (4014) ends the session', async () => {
    const { session, log } = makeSession();
    await session.enqueue([makeTrack()]);
    session.onClosed(4014, 'disconnected');
    await settle();
    expect(log.sessionEnds).toEqual(['disconnected']);
  });
});

describe('concurrency and guild isolation', () => {
  it('serialises simultaneous skips without corrupting the queue', async () => {
    const { session } = makeSession();
    const tracks = Array.from({ length: 6 }, () => makeTrack());
    await session.enqueue(tracks);
    await Promise.all([session.skip(), session.skip(), session.skip()]);
    expect(session.current).toEqual(tracks[3]);
    expect(session.upcoming).toEqual(tracks.slice(4));
    expect(session.history).toEqual(tracks.slice(0, 3));
  });

  it('a skip racing a natural track end never skips an extra track', async () => {
    const { session, player } = makeSession();
    const tracks = Array.from({ length: 4 }, () => makeTrack());
    await session.enqueue(tracks);
    const skipPromise = session.skip();
    player.finish(); // arrives with the generation captured before the skip replaced the track
    await skipPromise;
    await settle();
    expect(session.current).toEqual(tracks[1]);
  });

  it('keeps two guilds completely independent', async () => {
    const one = makeSession({ guildId: 'guild-1', voiceChannelId: 'v1' });
    const two = makeSession({ guildId: 'guild-2', voiceChannelId: 'v2' });
    const [a, b, c] = [makeTrack(), makeTrack(), makeTrack()];
    await one.session.enqueue([a, b]);
    await two.session.enqueue([c]);

    await one.session.setVolume(20);
    await one.session.setLoop('queue');
    await one.session.pause();
    await one.session.skip();

    expect(two.session.current).toEqual(c);
    expect(two.session.volume).toBe(100);
    expect(two.session.loopMode).toBe('off');
    expect(two.session.paused).toBe(false);
    expect(two.player.paused).toBe(false);
    expect(two.player.played).toEqual([c.encoded]);
    expect(one.player.played).toEqual([a.encoded, b.encoded]);

    await one.session.stop();
    expect(two.session.isEnded).toBe(false);
    expect(two.player.destroyed).toBe(false);
  });
});
