import { randomUUID } from 'node:crypto';
import { MusicQueue } from '../queue/MusicQueue.js';
import type {
  AudioPlayer,
  AudioPlayerListener,
  GuildSessionView,
  LoopMode,
  QueueTrack,
  SessionEndReason,
  SessionHooks,
  TrackEndReason,
  TrackOutcome,
} from '../types.js';
import { UserError } from '../../utils/errors.js';
import { AsyncMutex } from '../../utils/mutex.js';
import { clamp } from '../../utils/format.js';

export interface GuildSessionOptions {
  guildId: string;
  voiceChannelId: string;
  textChannelId: string;
  player: AudioPlayer;
  hooks: SessionHooks;
  volume?: number;
  loopMode?: LoopMode;
  maxQueueSize?: number;
  now?: () => number;
  /** Consecutive unplayable tracks tolerated before playback is abandoned. */
  maxConsecutiveFailures?: number;
  /** Times a track that fails mid-start is retried before it is skipped. Default 2. */
  playbackRetries?: number;
  /** Pause before each retry, in milliseconds. Default 1500. */
  retryDelayMs?: number;
}

export interface EnqueueResult {
  added: number;
  dropped: number;
  startedPlaying: boolean;
  /** 1-based position of the first added track in the upcoming list (0 if it started immediately). */
  position: number;
}

/**
 * All playback state for ONE guild. Every mutation runs inside a per-session mutex so
 * commands, button presses and Lavalink events can never interleave.
 */
export class GuildSession implements GuildSessionView, AudioPlayerListener {
  readonly id = randomUUID();
  readonly shortId = this.id.slice(0, 8);
  readonly guildId: string;
  readonly startedAt: number;
  voiceChannelId: string;
  textChannelId: string;

  readonly queue: MusicQueue<QueueTrack>;

  private _paused = false;
  private _volume: number;
  private ended = false;

  private readonly player: AudioPlayer;
  private readonly hooks: SessionHooks;
  private readonly mutex = new AsyncMutex();
  private readonly now: () => number;
  private readonly maxConsecutiveFailures: number;
  private readonly playbackRetries: number;
  private readonly retryDelayMs: number;
  private retryTrackId: string | null = null;
  private retryCount = 0;

  // Position tracking (estimated between Lavalink updates).
  private positionBaseMs = 0;
  private positionBaseAt = 0;

  // Listening-time accounting for the current track.
  private listenedAccumMs = 0;
  private listenedSince: number | null = null;

  private consecutiveFailures = 0;

  constructor(options: GuildSessionOptions) {
    this.guildId = options.guildId;
    this.voiceChannelId = options.voiceChannelId;
    this.textChannelId = options.textChannelId;
    this.player = options.player;
    this.hooks = options.hooks;
    this.now = options.now ?? Date.now;
    this.startedAt = this.now();
    this._volume = clamp(options.volume ?? 100, 1, 100);
    this.maxConsecutiveFailures = options.maxConsecutiveFailures ?? 3;
    this.playbackRetries = options.playbackRetries ?? 2;
    this.retryDelayMs = options.retryDelayMs ?? 1500;
    this.queue = new MusicQueue<QueueTrack>({ maxSize: options.maxQueueSize ?? 500 });
    this.queue.loop = options.loopMode ?? 'off';
    this.player.setListener(this);
  }

  // ---- read-only view -----------------------------------------------------------------

  get paused(): boolean {
    return this._paused;
  }
  get volume(): number {
    return this._volume;
  }
  get loopMode(): LoopMode {
    return this.queue.loop;
  }
  get current(): QueueTrack | null {
    return this.queue.current;
  }
  get upcoming(): readonly QueueTrack[] {
    return this.queue.upcoming;
  }
  get history(): readonly QueueTrack[] {
    return this.queue.history;
  }
  get isEnded(): boolean {
    return this.ended;
  }

  getPositionMs(): number {
    const track = this.queue.current;
    if (!track) return 0;
    const elapsed = this._paused ? 0 : this.now() - this.positionBaseAt;
    const pos = this.positionBaseMs + Math.max(0, elapsed);
    return track.isStream || track.durationMs <= 0 ? pos : Math.min(pos, track.durationMs);
  }

  // ---- commands -----------------------------------------------------------------------

  /** Adds tracks and starts playback when idle. */
  enqueue(tracks: readonly QueueTrack[]): Promise<EnqueueResult> {
    return this.mutex.runExclusive(async () => {
      this.assertActive();
      const wasIdle = this.queue.current === null;
      const upcomingBefore = this.queue.size;
      const added = this.queue.add(tracks);
      const dropped = tracks.length - added;
      if (added === 0) {
        throw new UserError(`The queue is full (${this.queue.size} tracks). Remove some tracks first.`, 'QUEUE_FULL');
      }
      let startedPlaying = false;
      if (wasIdle) {
        const next = this.queue.advance('ended');
        if (next) {
          await this.startTrack(next);
          startedPlaying = true;
        }
      } else {
        this.hooks.onStateChange(this);
      }
      return {
        added,
        dropped,
        startedPlaying,
        position: startedPlaying ? 0 : upcomingBefore + 1,
      };
    });
  }

  /** Skips the current track. Returns the next track, or null when the queue is finished. */
  skip(): Promise<QueueTrack | null> {
    return this.mutex.runExclusive(async () => {
      this.assertActive();
      const current = this.queue.current;
      if (!current) throw new UserError('Nothing is playing right now.', 'NOT_PLAYING');
      this.finishTrack(current, { type: 'SKIPPED', listenedMs: this.consumeListened() });
      const next = this.queue.advance('skipped');
      return this.playOrFinish(next);
    });
  }

  /** Goes back to the previous track in history. */
  previous(): Promise<QueueTrack> {
    return this.mutex.runExclusive(async () => {
      this.assertActive();
      const interrupted = this.queue.current;
      const prev = this.queue.previous();
      if (!prev) throw new UserError('There is no previous track to go back to.', 'NO_HISTORY');
      if (interrupted) this.finishTrack(interrupted, { type: 'STOPPED', listenedMs: this.consumeListened() });
      await this.startTrack(prev);
      return prev;
    });
  }

  /** Jumps to a 1-based position in the upcoming queue. */
  skipTo(position: number): Promise<QueueTrack> {
    return this.mutex.runExclusive(async () => {
      this.assertActive();
      if (this.queue.size === 0) throw new UserError('The queue is empty.', 'QUEUE_EMPTY');
      if (!Number.isInteger(position) || position < 1 || position > this.queue.size) {
        throw new UserError(`Pick a position between 1 and ${this.queue.size}.`, 'BAD_POSITION');
      }
      const current = this.queue.current;
      if (current) this.finishTrack(current, { type: 'SKIPPED', listenedMs: this.consumeListened() });
      const target = this.queue.jumpTo(position) as QueueTrack;
      await this.startTrack(target);
      return target;
    });
  }

  pause(): Promise<void> {
    return this.mutex.runExclusive(async () => {
      this.assertActive();
      if (!this.queue.current) throw new UserError('Nothing is playing right now.', 'NOT_PLAYING');
      if (this._paused) throw new UserError('Playback is already paused.', 'ALREADY_PAUSED');
      this.positionBaseMs = this.getPositionMs();
      this.positionBaseAt = this.now();
      this.accumulateListened();
      this._paused = true;
      try {
        await this.player.setPaused(true);
      } catch (error) {
        this._paused = false;
        this.listenedSince = this.now();
        throw error;
      }
      this.hooks.onStateChange(this);
    });
  }

  resume(): Promise<void> {
    return this.mutex.runExclusive(async () => {
      this.assertActive();
      if (!this.queue.current) throw new UserError('Nothing is playing right now.', 'NOT_PLAYING');
      if (!this._paused) throw new UserError('Playback is not paused.', 'NOT_PAUSED');
      await this.player.setPaused(false);
      this._paused = false;
      this.positionBaseAt = this.now();
      this.listenedSince = this.now();
      this.hooks.onStateChange(this);
    });
  }

  setVolume(volume: number): Promise<void> {
    return this.mutex.runExclusive(async () => {
      this.assertActive();
      const v = clamp(Math.round(volume), 1, 100);
      await this.player.setVolume(v);
      this._volume = v;
      this.hooks.onSettingsChange(this);
      this.hooks.onStateChange(this);
    });
  }

  setLoop(mode: LoopMode): Promise<void> {
    return this.mutex.runExclusive(async () => {
      this.assertActive();
      this.queue.loop = mode;
      this.hooks.onSettingsChange(this);
      this.hooks.onStateChange(this);
    });
  }

  shuffle(): Promise<number> {
    return this.mutex.runExclusive(async () => {
      this.assertActive();
      if (this.queue.size < 2) throw new UserError('You need at least two upcoming tracks to shuffle.', 'TOO_FEW');
      this.queue.shuffle();
      this.hooks.onStateChange(this);
      return this.queue.size;
    });
  }

  remove(position: number): Promise<QueueTrack> {
    return this.mutex.runExclusive(async () => {
      this.assertActive();
      if (this.queue.size === 0) throw new UserError('The queue is empty.', 'QUEUE_EMPTY');
      const removed = this.queue.remove(position);
      if (!removed) throw new UserError(`Pick a position between 1 and ${this.queue.size}.`, 'BAD_POSITION');
      this.hooks.onStateChange(this);
      return removed;
    });
  }

  clearUpcoming(): Promise<number> {
    return this.mutex.runExclusive(async () => {
      this.assertActive();
      const n = this.queue.clearUpcoming();
      if (n === 0) throw new UserError('The queue is already empty.', 'QUEUE_EMPTY');
      this.hooks.onStateChange(this);
      return n;
    });
  }

  /** Stops playback, clears the queue and ends the session. */
  stop(reason: SessionEndReason = 'stopped'): Promise<void> {
    return this.mutex.runExclusive(async () => {
      if (this.ended) return;
      const current = this.queue.current;
      if (current) this.finishTrack(current, { type: 'STOPPED', listenedMs: this.consumeListened() });
      this.queue.reset();
      await this.endLocked(reason);
    });
  }

  // ---- audio player events ------------------------------------------------------------

  onTrackEnd(reason: TrackEndReason, generation: number): void {
    // "stopped", "replaced" and "cleanup" are caused by our own calls and need no handling.
    if (reason !== 'finished' && reason !== 'loadFailed') return;
    void this.mutex.runExclusive(async () => {
      if (this.ended || generation !== this.player.generation) return;
      const current = this.queue.current;
      if (!current) return;
      if (reason === 'loadFailed') {
        await this.retryOrFail(current, 'LOAD_FAILED', `Couldn't play **${current.title}**. Skipping it.`);
        return;
      }
      this.consecutiveFailures = 0;
      this.finishTrack(current, { type: 'COMPLETED', listenedMs: this.consumeListened() });
      await this.playOrFinish(this.queue.advance('ended'));
    });
  }

  onTrackException(message: string, generation: number): void {
    void this.mutex.runExclusive(async () => {
      if (this.ended || generation !== this.player.generation) return;
      const current = this.queue.current;
      if (!current) return;
      await this.retryOrFail(current, 'TRACK_EXCEPTION', `Playback of **${current.title}** failed. Skipping it.`);
      void message;
    });
  }

  onTrackStuck(generation: number): void {
    void this.mutex.runExclusive(async () => {
      if (this.ended || generation !== this.player.generation) return;
      const current = this.queue.current;
      if (!current) return;
      await this.handleFailure(current, 'TRACK_STUCK', `**${current.title}** got stuck. Skipping it.`);
    });
  }

  onPosition(positionMs: number): void {
    this.positionBaseMs = positionMs;
    this.positionBaseAt = this.now();
  }

  onClosed(code: number, reason: string): void {
    // 4014 = disconnected / channel deleted. The adapter/manager decides how to react;
    // the session simply learns that the voice link is gone.
    if (code === 4014 || code === 4006) {
      void this.stop('disconnected').catch(() => undefined);
    }
    void reason;
  }

  /** Ends the session because of an external condition (idle, alone, node lost, shutdown). */
  end(reason: SessionEndReason): Promise<void> {
    return this.stop(reason);
  }

  // ---- internals ----------------------------------------------------------------------

  private assertActive(): void {
    if (this.ended) throw new UserError('This player session has ended. Start playback again with the play command.', 'SESSION_ENDED');
  }

  /**
   * Remote sources (YouTube in particular) fail intermittently, so a track that fails to start is
   * retried a couple of times, quietly, before it is reported and skipped.
   */
  private async retryOrFail(track: QueueTrack, code: string, notice: string): Promise<void> {
    if (this.retryTrackId !== track.id) {
      this.retryTrackId = track.id;
      this.retryCount = 0;
    }
    if (this.retryCount < this.playbackRetries) {
      this.retryCount += 1;
      if (this.retryDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs));
      // The session may have been stopped or skipped while waiting.
      if (this.ended || this.queue.current?.id !== track.id) return;
      try {
        await this.player.play(track.encoded);
        this.positionBaseMs = 0;
        this.positionBaseAt = this.now();
        this.listenedSince = this.now();
        return;
      } catch {
        // Could not even resend the track; fall through to the normal failure path.
      }
    }
    await this.handleFailure(track, code, notice);
  }

  private async handleFailure(track: QueueTrack, code: string, notice: string): Promise<void> {
    this.consecutiveFailures += 1;
    this.finishTrack(track, { type: 'ERROR', listenedMs: this.consumeListened(), errorCode: code });
    this.hooks.onNotice(this, notice);
    if (this.consecutiveFailures >= this.maxConsecutiveFailures) {
      this.hooks.onNotice(this, 'Several tracks in a row failed, so I stopped the queue. Try again in a moment.');
      this.queue.reset();
      await this.endLocked('error');
      return;
    }
    await this.playOrFinish(this.queue.advance('skipped'));
  }

  private async playOrFinish(next: QueueTrack | null): Promise<QueueTrack | null> {
    if (next) {
      await this.startTrack(next);
      return next;
    }
    this.positionBaseMs = 0;
    this.positionBaseAt = this.now();
    this._paused = false;
    try {
      await this.player.stop();
    } catch {
      // The player may already be gone; nothing else to clean up.
    }
    this.hooks.onQueueFinished(this);
    return null;
  }

  private async startTrack(track: QueueTrack): Promise<void> {
    let attempts = 0;
    let candidate: QueueTrack | null = track;
    while (candidate) {
      try {
        this._paused = false;
        await this.player.play(candidate.encoded);
        this.positionBaseMs = 0;
        this.positionBaseAt = this.now();
        this.listenedAccumMs = 0;
        this.listenedSince = this.now();
        this.consecutiveFailures = 0;
        this.hooks.onTrackStart(this, candidate);
        return;
      } catch (error) {
        attempts += 1;
        this.consecutiveFailures += 1;
        this.finishTrack(candidate, { type: 'ERROR', listenedMs: 0, errorCode: 'PLAY_FAILED' });
        this.hooks.onNotice(this, `Couldn't start **${candidate.title}**. Skipping it.`);
        void error;
        if (attempts >= this.maxConsecutiveFailures || this.consecutiveFailures >= this.maxConsecutiveFailures) {
          this.queue.reset();
          this.hooks.onNotice(this, 'I could not reach the audio server, so I stopped the queue. Try again in a moment.');
          await this.endLocked('error');
          return;
        }
        candidate = this.queue.advance('skipped');
      }
    }
    this.hooks.onQueueFinished(this);
  }

  private finishTrack(track: QueueTrack, outcome: TrackOutcome): void {
    this.hooks.onTrackEnd(this, track, outcome);
  }

  private accumulateListened(): void {
    if (this.listenedSince !== null) {
      this.listenedAccumMs += Math.max(0, this.now() - this.listenedSince);
      this.listenedSince = null;
    }
  }

  /** Returns the time listened to the current track and resets the accumulator. */
  private consumeListened(): number {
    this.accumulateListened();
    const total = this.listenedAccumMs;
    this.listenedAccumMs = 0;
    return Math.round(total);
  }

  private async endLocked(reason: SessionEndReason): Promise<void> {
    if (this.ended) return;
    this.ended = true;
    try {
      await this.player.destroy();
    } catch {
      // Already disconnected.
    }
    this.hooks.onSessionEnd(this, reason);
  }
}
