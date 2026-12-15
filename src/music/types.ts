export type LoopMode = 'off' | 'track' | 'queue';

export interface Requester {
  id: string;
  name: string;
  avatarHash?: string | null;
}

/** A track that is (or will be) playable through Lavalink. */
export interface QueueTrack {
  /** Unique per queue entry, so the same song can be queued twice. */
  id: string;
  /** Lavalink encoded track. */
  encoded: string;
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
  durationMs: number;
  /** Public page for the audio (YouTube URL). */
  uri?: string;
  /** Lavalink source name, e.g. "youtube". */
  source: string;
  /** Source identifier, e.g. the YouTube video id. */
  identifier: string;
  spotifyId?: string;
  isStream: boolean;
  requester: Requester;
}

export type TrackOutcomeType = 'COMPLETED' | 'SKIPPED' | 'STOPPED' | 'ERROR';

export interface TrackOutcome {
  type: TrackOutcomeType;
  listenedMs: number;
  errorCode?: string;
}

export type SessionEndReason =
  | 'stopped'
  | 'idle'
  | 'alone'
  | 'disconnected'
  | 'node-lost'
  | 'shutdown'
  | 'error';

export type TrackEndReason = 'finished' | 'loadFailed' | 'stopped' | 'replaced' | 'cleanup';

/** Events an AudioPlayer reports back to its session. */
export interface AudioPlayerListener {
  /** `generation` is the player's play-generation at the moment the event arrived. */
  onTrackEnd(reason: TrackEndReason, generation: number): void;
  onTrackException(message: string, generation: number): void;
  onTrackStuck(generation: number): void;
  onPosition(positionMs: number): void;
  onClosed(code: number, reason: string): void;
}

/**
 * The minimal audio backend a GuildSession needs. Implemented by the Shoukaku
 * adapter in production and by a fake in tests.
 */
export interface AudioPlayer {
  /** Incremented on every play() call. Used to discard stale track-end events. */
  readonly generation: number;
  play(encoded: string): Promise<void>;
  setPaused(paused: boolean): Promise<void>;
  setVolume(volume: number): Promise<void>;
  stop(): Promise<void>;
  destroy(): Promise<void>;
  setListener(listener: AudioPlayerListener): void;
}

export interface SessionHooks {
  onTrackStart(session: GuildSessionView, track: QueueTrack): void;
  onTrackEnd(session: GuildSessionView, track: QueueTrack, outcome: TrackOutcome): void;
  /** Playback state (paused/volume/loop/queue) changed and the player UI should refresh. */
  onStateChange(session: GuildSessionView): void;
  /** Volume or loop mode changed and should be persisted. */
  onSettingsChange(session: GuildSessionView): void;
  /** The queue ran out of tracks; the session stays alive until the idle timer fires. */
  onQueueFinished(session: GuildSessionView): void;
  /** Short message for the text channel (e.g. "Skipped X: unplayable"). */
  onNotice(session: GuildSessionView, message: string): void;
  onSessionEnd(session: GuildSessionView, reason: SessionEndReason): void;
}

/** Read-only surface of a session that hooks may use. */
export interface GuildSessionView {
  readonly id: string;
  readonly shortId: string;
  readonly guildId: string;
  readonly voiceChannelId: string;
  textChannelId: string;
  readonly paused: boolean;
  readonly volume: number;
  readonly loopMode: LoopMode;
  readonly current: QueueTrack | null;
  readonly upcoming: readonly QueueTrack[];
  readonly history: readonly QueueTrack[];
  getPositionMs(): number;
}
