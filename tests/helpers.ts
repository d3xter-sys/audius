import { vi } from 'vitest';
import { GuildSession } from '../src/music/session/GuildSession.js';
import type {
  AudioPlayer,
  AudioPlayerListener,
  QueueTrack,
  SessionEndReason,
  SessionHooks,
  TrackOutcome,
} from '../src/music/types.js';
import type { LavalinkTrack } from '../src/music/lavalink/LavalinkService.js';

let counter = 0;

export function makeTrack(overrides: Partial<QueueTrack> = {}): QueueTrack {
  counter += 1;
  return {
    id: `track-${counter}`,
    encoded: `encoded-${counter}`,
    title: `Song ${counter}`,
    artist: `Artist ${counter}`,
    durationMs: 200_000,
    source: 'youtube',
    identifier: `vid${String(counter).padStart(8, '0')}`,
    isStream: false,
    requester: { id: 'user-1', name: 'Tester' },
    ...overrides,
  };
}

export function makeLavalinkTrack(overrides: Partial<LavalinkTrack> = {}): LavalinkTrack {
  counter += 1;
  return {
    encoded: `enc-${counter}`,
    title: `Result ${counter}`,
    author: 'Some Channel',
    lengthMs: 200_000,
    identifier: `ytid${String(counter).padStart(7, '0')}`,
    isStream: false,
    sourceName: 'youtube',
    uri: `https://www.youtube.com/watch?v=ytid${String(counter).padStart(7, '0')}`,
    ...overrides,
  };
}

/** In-memory AudioPlayer that records calls and lets tests fire Lavalink-style events. */
export class FakeAudioPlayer implements AudioPlayer {
  generation = 0;
  played: string[] = [];
  paused = false;
  volume = 100;
  destroyed = false;
  stopCalls = 0;
  failNextPlay = false;
  failAllPlays = false;
  listener: AudioPlayerListener | null = null;

  setListener(listener: AudioPlayerListener): void {
    this.listener = listener;
  }
  async play(encoded: string): Promise<void> {
    if (this.failAllPlays || this.failNextPlay) {
      this.failNextPlay = false;
      throw new Error('play failed');
    }
    this.generation += 1;
    this.played.push(encoded);
  }
  async setPaused(paused: boolean): Promise<void> {
    this.paused = paused;
  }
  async setVolume(volume: number): Promise<void> {
    this.volume = volume;
  }
  async stop(): Promise<void> {
    this.generation += 1;
    this.stopCalls += 1;
  }
  async destroy(): Promise<void> {
    this.destroyed = true;
  }

  /** Simulates Lavalink reporting that the current track finished naturally. */
  finish(): void {
    this.listener?.onTrackEnd('finished', this.generation);
  }
  /** Simulates a stale "finished" event that was received before the track was replaced. */
  finishWithGeneration(generation: number): void {
    this.listener?.onTrackEnd('finished', generation);
  }
}

export interface HookLog {
  starts: QueueTrack[];
  ends: { track: QueueTrack; outcome: TrackOutcome }[];
  notices: string[];
  finished: number;
  sessionEnds: SessionEndReason[];
  stateChanges: number;
  settingsChanges: number;
}

export function makeHooks(): { hooks: SessionHooks; log: HookLog } {
  const log: HookLog = { starts: [], ends: [], notices: [], finished: 0, sessionEnds: [], stateChanges: 0, settingsChanges: 0 };
  const hooks: SessionHooks = {
    onTrackStart: (_s, track) => void log.starts.push(track),
    onTrackEnd: (_s, track, outcome) => void log.ends.push({ track, outcome }),
    onStateChange: () => void (log.stateChanges += 1),
    onSettingsChange: () => void (log.settingsChanges += 1),
    onQueueFinished: () => void (log.finished += 1),
    onNotice: (_s, message) => void log.notices.push(message),
    onSessionEnd: (_s, reason) => void log.sessionEnds.push(reason),
  };
  return { hooks, log };
}

export function makeSession(opts: { guildId?: string; voiceChannelId?: string; now?: () => number; maxQueueSize?: number; playbackRetries?: number } = {}) {
  const player = new FakeAudioPlayer();
  const { hooks, log } = makeHooks();
  const session = new GuildSession({
    guildId: opts.guildId ?? 'guild-1',
    voiceChannelId: opts.voiceChannelId ?? 'voice-1',
    textChannelId: 'text-1',
    player,
    hooks,
    ...(opts.now ? { now: opts.now } : {}),
    ...(opts.maxQueueSize ? { maxQueueSize: opts.maxQueueSize } : {}),
    playbackRetries: opts.playbackRetries ?? 0,
    retryDelayMs: 0,
  });
  return { session, player, log };
}

/** Waits for queued microtasks/mutex chains to settle. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
}

export function spyAll<T extends object>(obj: T): T {
  for (const key of Object.keys(obj) as (keyof T)[]) {
    if (typeof obj[key] === 'function') vi.spyOn(obj, key as never);
  }
  return obj;
}
