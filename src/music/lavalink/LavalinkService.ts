import { Connectors, LoadType, Shoukaku, type Node, type Player, type Track } from 'shoukaku';
import type { Client } from 'discord.js';
import type { AppConfig } from '../../config/env.js';
import { childLogger } from '../../logging/logger.js';
import { UserError } from '../../utils/errors.js';
import type { AudioPlayer, AudioPlayerListener } from '../types.js';

const log = childLogger('lavalink');

/** Shoukaku's connection State enum is not exported; these are its numeric values. */
const NODE_CONNECTING = 0;
const NODE_CONNECTED = 1;

/** A track as returned by Lavalink, normalised for the rest of the app. */
export interface LavalinkTrack {
  encoded: string;
  title: string;
  author: string;
  lengthMs: number;
  uri?: string;
  identifier: string;
  artworkUrl?: string;
  isStream: boolean;
  sourceName: string;
}

export type LoadResult =
  | { type: 'track'; tracks: LavalinkTrack[] }
  | { type: 'search'; tracks: LavalinkTrack[] }
  | { type: 'playlist'; tracks: LavalinkTrack[]; name: string }
  | { type: 'empty'; tracks: [] }
  | { type: 'error'; tracks: []; message: string };

/** Search/resolve capability. The resolver depends on this, not on Shoukaku. */
export interface TrackSearchBackend {
  load(identifier: string): Promise<LoadResult>;
}

export type LavalinkStatus = 'connected' | 'connecting' | 'disconnected';

export interface LavalinkEvents {
  onNodeReady(reconnected: boolean): void;
  onNodeLost(): void;
}

function normalise(track: Track): LavalinkTrack {
  const info = track.info;
  const normalised: LavalinkTrack = {
    encoded: track.encoded,
    title: info.title,
    author: info.author,
    lengthMs: info.length,
    identifier: info.identifier,
    isStream: info.isStream,
    sourceName: info.sourceName,
  };
  if (info.uri) normalised.uri = info.uri;
  if (info.artworkUrl) normalised.artworkUrl = info.artworkUrl;
  return normalised;
}

/** Adapts a Shoukaku Player to the AudioPlayer interface used by GuildSession. */
class ShoukakuAudioPlayer implements AudioPlayer {
  generation = 0;
  private listener: AudioPlayerListener | null = null;
  private destroyed = false;

  constructor(
    private readonly shoukaku: Shoukaku,
    private readonly player: Player,
    private readonly guildId: string,
  ) {
    player.on('end', (event) => this.listener?.onTrackEnd(event.reason, this.generation));
    player.on('exception', (event) => this.listener?.onTrackException(event.exception.message, this.generation));
    player.on('stuck', () => this.listener?.onTrackStuck(this.generation));
    player.on('update', (data) => this.listener?.onPosition(data.state.position));
    player.on('closed', (event) => this.listener?.onClosed(event.code, event.reason));
  }

  setListener(listener: AudioPlayerListener): void {
    this.listener = listener;
  }

  async play(encoded: string): Promise<void> {
    this.generation += 1;
    await this.player.playTrack({ track: { encoded } });
  }

  async setPaused(paused: boolean): Promise<void> {
    await this.player.setPaused(paused);
  }

  async setVolume(volume: number): Promise<void> {
    await this.player.setGlobalVolume(volume);
  }

  async stop(): Promise<void> {
    this.generation += 1;
    await this.player.stopTrack();
  }

  async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;
    this.generation += 1;
    this.player.removeAllListeners();
    await this.shoukaku.leaveVoiceChannel(this.guildId);
  }
}

/** How long Lavalink may stay unreachable before the bot restarts itself. */
const MAX_OFFLINE_MS = 5 * 60_000;

export class LavalinkService implements TrackSearchBackend {
  readonly shoukaku: Shoukaku;
  private readonly nodeName = 'main';
  private events: LavalinkEvents | null = null;
  private offlineChecks = 0;
  private offlineSince: number | null = null;

  constructor(client: Client, config: AppConfig) {
    this.shoukaku = new Shoukaku(
      new Connectors.DiscordJS(client),
      [
        {
          name: this.nodeName,
          url: `${config.lavalink.host}:${config.lavalink.port}`,
          auth: config.lavalink.password,
          secure: config.lavalink.secure,
        },
      ],
      {
        resume: true,
        resumeTimeout: 60,
        resumeByLibrary: true,
        reconnectTries: 20,
        reconnectInterval: 5,
        restTimeout: 20_000,
        moveOnDisconnect: false,
        voiceConnectionTimeout: 15,
        userAgent: 'AUDIUS/1.0',
      },
    );

    this.shoukaku.on('ready', (name, lavalinkResume, libraryResume) => {
      log.info({ node: name, lavalinkResume, libraryResume }, 'Lavalink node ready');
      this.events?.onNodeReady(lavalinkResume || libraryResume);
    });
    this.shoukaku.on('error', (name, error) => {
      log.error({ node: name, err: error.message }, 'Lavalink node error');
    });
    this.shoukaku.on('close', (name, code, reason) => {
      log.warn({ node: name, code, reason }, 'Lavalink websocket closed');
    });
    this.shoukaku.on('reconnecting', (name, left, interval) => {
      log.warn({ node: name, left, interval }, 'Reconnecting to Lavalink');
    });
    this.shoukaku.on('disconnect', (name, count) => {
      log.error({ node: name, players: count }, 'Lavalink node disconnected');
      this.events?.onNodeLost();
    });

    // Shoukaku retries on its own, but after a Lavalink restart it can end up offline without trying
    // again. This watchdog notices that and forces a reconnect, so the bot never needs a manual restart.
    const watchdog = setInterval(() => {
      this.reconnectIfStuck();
      this.exitIfOfflineTooLong();
    }, 10_000);
    watchdog.unref();
  }

  /**
   * Called periodically. If the node has been offline for two checks in a row (so Shoukaku's own retry
   * loop has had its chance), starts a new connection attempt. Returns true when it did so.
   */
  reconnectIfStuck(): boolean {
    const node = this.shoukaku.nodes.get(this.nodeName);
    if (!node) return false;
    if (node.state === NODE_CONNECTED || node.state === NODE_CONNECTING) {
      this.offlineChecks = 0;
      return false;
    }
    this.offlineChecks += 1;
    if (this.offlineChecks < 2) return false;
    this.offlineChecks = 0;
    log.warn({ node: this.nodeName, state: node.state }, 'Lavalink node is offline, forcing a reconnect');
    node.connect().catch((error: unknown) => {
      log.error({ err: error instanceof Error ? error.message : String(error) }, 'Forced Lavalink reconnect failed');
    });
    return true;
  }

  /**
   * Last resort. After a server reboot Docker can start the bot before Lavalink is ready, and the connection
   * can then stay stuck in a way the retries above do not fix. If Lavalink has not been connected for five
   * minutes, shut the bot down cleanly so Docker (restart: unless-stopped) starts it again from scratch.
   * Returns true when it asked the process to stop.
   */
  exitIfOfflineTooLong(now: number = Date.now(), stop: () => void = () => process.kill(process.pid, 'SIGTERM')): boolean {
    const node = this.shoukaku.nodes.get(this.nodeName);
    if (node && node.state === NODE_CONNECTED) {
      this.offlineSince = null;
      return false;
    }
    this.offlineSince ??= now;
    if (now - this.offlineSince < MAX_OFFLINE_MS) return false;
    log.error({ node: this.nodeName, offlineMs: now - this.offlineSince }, 'Lavalink has been unreachable too long, restarting the bot');
    this.offlineSince = now; // do not ask twice while the shutdown is in progress
    stop();
    return true;
  }

  setEvents(events: LavalinkEvents): void {
    this.events = events;
  }

  status(): LavalinkStatus {
    const node = this.shoukaku.nodes.get(this.nodeName);
    if (!node) return 'disconnected';
    if (node.state === NODE_CONNECTED) return 'connected';
    if (node.state === NODE_CONNECTING) return 'connecting';
    return 'disconnected';
  }

  nodeCount(): number {
    let n = 0;
    for (const node of this.shoukaku.nodes.values()) if (node.state === NODE_CONNECTED) n += 1;
    return n;
  }

  private idealNode(): Node {
    const node = this.shoukaku.getIdealNode();
    if (!node) {
      throw new UserError(
        'The audio server is not reachable right now. Please try again in a moment.',
        'LAVALINK_DOWN',
      );
    }
    return node;
  }

  async load(identifier: string): Promise<LoadResult> {
    const node = this.idealNode();
    let response;
    try {
      response = await node.rest.resolve(identifier);
    } catch (error) {
      log.warn({ err: error instanceof Error ? error.message : String(error) }, 'Lavalink resolve failed');
      throw new UserError('The audio server did not respond. Please try again in a moment.', 'LAVALINK_ERROR');
    }
    if (!response) return { type: 'empty', tracks: [] };
    switch (response.loadType) {
      case LoadType.TRACK:
        return { type: 'track', tracks: [normalise(response.data)] };
      case LoadType.SEARCH:
        return { type: 'search', tracks: response.data.map(normalise) };
      case LoadType.PLAYLIST:
        return { type: 'playlist', name: response.data.info.name, tracks: response.data.tracks.map(normalise) };
      case LoadType.ERROR:
        log.warn({ cause: response.data.cause, message: response.data.message }, 'Lavalink load error');
        return { type: 'error', tracks: [], message: response.data.message };
      default:
        return { type: 'empty', tracks: [] };
    }
  }

  /** Joins a voice channel and returns an AudioPlayer bound to the guild. */
  async join(guildId: string, channelId: string, shardId: number, volume: number): Promise<AudioPlayer> {
    this.idealNode();
    let player: Player;
    try {
      player = await this.shoukaku.joinVoiceChannel({ guildId, channelId, shardId, deaf: true });
    } catch (error) {
      log.warn({ guildId, err: error instanceof Error ? error.message : String(error) }, 'Joining voice failed');
      throw new UserError(
        "I couldn't join that voice channel. Check that I have permission to connect and speak there.",
        'VOICE_JOIN_FAILED',
      );
    }
    const adapter = new ShoukakuAudioPlayer(this.shoukaku, player, guildId);
    await player.setGlobalVolume(volume);
    return adapter;
  }

  /** Leaves a guild's voice channel regardless of session state. */
  async leave(guildId: string): Promise<void> {
    try {
      await this.shoukaku.leaveVoiceChannel(guildId);
    } catch {
      // Not connected.
    }
  }

  async shutdown(): Promise<void> {
    for (const name of [...this.shoukaku.nodes.keys()]) {
      try {
        this.shoukaku.removeNode(name, 'shutdown');
      } catch {
        // ignore
      }
    }
  }
}
