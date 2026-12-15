import type { QueueTrack, TrackOutcomeType } from '../music/types.js';

export interface AnalyticsGuild {
  id: string;
  name: string;
  iconHash?: string | null;
}

export interface AnalyticsUser {
  id: string;
  username: string;
  avatarHash?: string | null;
}

export interface AnalyticsTrack {
  key: string;
  source: string;
  identifier: string;
  spotifyId?: string;
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
  durationMs: number;
  uri?: string;
}

export type PlaybackEventKind = 'STARTED' | TrackOutcomeType;

export interface PlaybackRecord {
  type: PlaybackEventKind;
  guild: AnalyticsGuild;
  user: AnalyticsUser | null;
  track: AnalyticsTrack;
  sessionId: string;
  voiceChannelId: string;
  listenedMs: number;
  errorCode?: string;
  at: Date;
}

export interface CommandRecord {
  guild: AnalyticsGuild | null;
  user: AnalyticsUser;
  command: string;
  success: boolean;
  errorCode?: string;
  durationMs: number;
  at: Date;
}

export interface SettingsRecord {
  guild: AnalyticsGuild;
  volume?: number;
  loopMode?: 'OFF' | 'TRACK' | 'QUEUE';
  textChannelId?: string;
}

export type ServiceLevel = 'INFO' | 'WARN' | 'ERROR';

export type AnalyticsStatus = 'up' | 'down' | 'disabled';

export interface HeartbeatSnapshot {
  startedAt: Date;
  version: string;
  gatewayStatus: string;
  gatewayPingMs: number | null;
  lavalinkStatus: string;
  lavalinkNodes: number;
  guildCount: number;
  activeSessions: number;
}

/** Everything the bot reports about itself. Implementations must never throw into callers. */
export interface Analytics {
  readonly status: AnalyticsStatus;
  start(): Promise<void>;
  stop(): Promise<void>;
  guildSeen(guild: AnalyticsGuild, active: boolean): void;
  sessionStarted(sessionId: string, guild: AnalyticsGuild, voiceChannelId: string): void;
  sessionEnded(sessionId: string): void;
  playback(record: PlaybackRecord): void;
  command(record: CommandRecord): void;
  settings(record: SettingsRecord): void;
  serviceEvent(level: ServiceLevel, kind: string, message: string): void;
  heartbeat(snapshot: HeartbeatSnapshot): Promise<void>;
  /** Errors recorded in roughly the last hour (for the heartbeat). */
  recentErrorCount(): number;
  flush(): Promise<void>;
}

export function trackKey(track: Pick<QueueTrack, 'spotifyId' | 'source' | 'identifier'>): string {
  return track.spotifyId ? `spotify:${track.spotifyId}` : `${track.source}:${track.identifier}`;
}

export function toAnalyticsTrack(track: QueueTrack): AnalyticsTrack {
  return {
    key: trackKey(track),
    source: track.source,
    identifier: track.identifier,
    ...(track.spotifyId ? { spotifyId: track.spotifyId } : {}),
    title: track.title.slice(0, 300),
    artist: track.artist.slice(0, 300),
    ...(track.album ? { album: track.album.slice(0, 300) } : {}),
    ...(track.artworkUrl ? { artworkUrl: track.artworkUrl } : {}),
    durationMs: Math.max(0, Math.min(Math.round(track.durationMs), 2_000_000_000)),
    ...(track.uri ? { uri: track.uri } : {}),
  };
}
