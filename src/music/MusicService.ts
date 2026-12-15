import { PermissionFlagsBits, type Client, type Guild, type GuildMember, type GuildTextBasedChannel } from 'discord.js';
import { toAnalyticsTrack, type Analytics, type AnalyticsGuild, type AnalyticsUser } from '../analytics/types.js';
import type { AppConfig } from '../config/env.js';
import type { SettingsService } from '../database/SettingsService.js';
import { childLogger } from '../logging/logger.js';
import type { PlayerPresenter } from '../ui/PlayerPresenter.js';
import { noticeEmbed } from '../ui/embeds.js';
import { UserError } from '../utils/errors.js';
import { assertCanPlay } from './access.js';
import type { LavalinkService } from './lavalink/LavalinkService.js';
import type { ResolveResult, TrackResolver } from './resolve/TrackResolver.js';
import { GuildSession, type EnqueueResult } from './session/GuildSession.js';
import type { SessionManager } from './session/SessionManager.js';
import type { SyncedLyricsManager } from './SyncedLyricsManager.js';
import type { GuildSessionView, QueueTrack, SessionEndReason, SessionHooks, TrackOutcome } from './types.js';

const log = childLogger('music');

export interface MusicServiceDeps {
  client: Client;
  config: AppConfig;
  lavalink: LavalinkService;
  resolver: TrackResolver;
  sessions: SessionManager;
  settings: SettingsService;
  presenter: PlayerPresenter;
  synced: SyncedLyricsManager;
  analytics: Analytics;
}

export interface PlayRequest {
  guild: Guild;
  member: GuildMember;
  textChannel: GuildTextBasedChannel;
  query: string;
}

export interface PlayOutcome {
  session: GuildSession;
  resolved: ResolveResult;
  enqueue: EnqueueResult;
}

/** Orchestrates resolving, voice connection, sessions, presenter and analytics. */
export class MusicService {
  private readonly idleTimers = new Map<string, NodeJS.Timeout>();
  private readonly aloneTimers = new Map<string, NodeJS.Timeout>();

  constructor(private readonly deps: MusicServiceDeps) {}

  get sessions(): SessionManager {
    return this.deps.sessions;
  }

  async play(request: PlayRequest): Promise<PlayOutcome> {
    const { guild, member, textChannel, query } = request;
    const { sessions, lavalink, resolver } = this.deps;

    const voiceChannel = member.voice.channel;
    const existing = sessions.get(guild.id);
    const voiceChannelId = assertCanPlay(existing, voiceChannel?.id);
    if (!voiceChannel) throw new UserError('Join a voice channel first, then try again.', 'NOT_IN_VOICE');

    if (lavalink.status() !== 'connected') {
      throw new UserError('The audio server is not reachable right now. Please try again in a moment.', 'LAVALINK_DOWN');
    }

    if (!existing) this.assertVoicePermissions(guild, voiceChannel);

    const requester = { id: member.id, name: member.displayName, avatarHash: member.user.avatar };
    const resolved = await resolver.resolve(query, requester);

    const session = await sessions.getOrCreate(guild.id, async () => {
      this.assertVoicePermissions(guild, voiceChannel);
      const prefs = await this.deps.settings.get(guild.id);
      const player = await lavalink.join(guild.id, voiceChannelId, guild.shardId, prefs.volume);
      const created = new GuildSession({
        guildId: guild.id,
        voiceChannelId,
        textChannelId: textChannel.id,
        player,
        hooks: this.hooks(),
        volume: prefs.volume,
        loopMode: prefs.loopMode,
        maxQueueSize: this.deps.config.maxQueueSize,
      });
      this.deps.analytics.sessionStarted(created.id, this.guildInfo(guild.id), voiceChannelId);
      log.info({ guildId: guild.id, sessionId: created.shortId }, 'Session created');
      return created;
    });

    // Another user may have created the session in a different channel while we were resolving.
    assertCanPlay(session, voiceChannelId);

    if (session.textChannelId !== textChannel.id) {
      session.textChannelId = textChannel.id;
      this.deps.settings.save(this.guildInfo(guild.id), { textChannelId: textChannel.id });
    }
    this.clearTimer(this.idleTimers, guild.id);

    const enqueue = await session.enqueue(resolved.tracks);
    return { session, resolved, enqueue };
  }

  private assertVoicePermissions(guild: Guild, channel: NonNullable<GuildMember['voice']['channel']>): void {
    const me = guild.members.me;
    const perms = me ? channel.permissionsFor(me) : null;
    if (!perms) return;
    const missing: string[] = [];
    if (!perms.has(PermissionFlagsBits.ViewChannel)) missing.push('View Channel');
    if (!perms.has(PermissionFlagsBits.Connect)) missing.push('Connect');
    if (!perms.has(PermissionFlagsBits.Speak)) missing.push('Speak');
    if (missing.length > 0) {
      throw new UserError(`I need these permissions in <#${channel.id}>: ${missing.join(', ')}.`, 'MISSING_PERMISSIONS');
    }
    if (channel.userLimit > 0 && channel.members.size >= channel.userLimit && !channel.members.has(guild.client.user.id)) {
      throw new UserError('That voice channel is full.', 'CHANNEL_FULL');
    }
  }

  // ---- lifecycle helpers ----------------------------------------------------------------

  /** Called when the human count of a session's voice channel changes. */
  checkAlone(guildId: string, humanCount: number): void {
    const session = this.deps.sessions.get(guildId);
    if (!session) return;
    if (humanCount > 0) {
      this.clearTimer(this.aloneTimers, guildId);
      return;
    }
    if (this.aloneTimers.has(guildId)) return;
    const timer = setTimeout(() => {
      this.aloneTimers.delete(guildId);
      const current = this.deps.sessions.get(guildId);
      if (current && current.id === session.id) void current.end('alone');
    }, this.deps.config.aloneLeaveSeconds * 1000);
    timer.unref();
    this.aloneTimers.set(guildId, timer);
  }

  /** The bot itself was moved to another channel by a moderator. */
  botMoved(guildId: string, newChannelId: string): void {
    const session = this.deps.sessions.get(guildId);
    if (session) session.voiceChannelId = newChannelId;
  }

  async endAll(reason: SessionEndReason): Promise<void> {
    await Promise.allSettled(this.deps.sessions.all().map((s) => s.end(reason)));
  }

  private clearTimer(map: Map<string, NodeJS.Timeout>, key: string): void {
    const t = map.get(key);
    if (t) clearTimeout(t);
    map.delete(key);
  }

  private guildInfo(guildId: string): AnalyticsGuild {
    const guild = this.deps.client.guilds.cache.get(guildId);
    return { id: guildId, name: guild?.name ?? guildId, iconHash: guild?.icon ?? null };
  }

  private requesterInfo(track: QueueTrack): AnalyticsUser {
    return { id: track.requester.id, username: track.requester.name, avatarHash: track.requester.avatarHash ?? null };
  }

  // ---- session hooks ----------------------------------------------------------------------

  private hooks(): SessionHooks {
    const { presenter, analytics, synced, settings } = this.deps;
    return {
      onTrackStart: (session, track) => {
        this.clearTimer(this.idleTimers, session.guildId);
        void synced.stopGuild(session.guildId);
        presenter.trackStarted(session);
        analytics.playback({
          type: 'STARTED',
          guild: this.guildInfo(session.guildId),
          user: this.requesterInfo(track),
          track: toAnalyticsTrack(track),
          sessionId: session.id,
          voiceChannelId: session.voiceChannelId,
          listenedMs: 0,
          at: new Date(),
        });
      },

      onTrackEnd: (session, track, outcome: TrackOutcome) => {
        void synced.stopGuild(session.guildId);
        analytics.playback({
          type: outcome.type,
          guild: this.guildInfo(session.guildId),
          user: this.requesterInfo(track),
          track: toAnalyticsTrack(track),
          sessionId: session.id,
          voiceChannelId: session.voiceChannelId,
          listenedMs: outcome.listenedMs,
          ...(outcome.errorCode ? { errorCode: outcome.errorCode } : {}),
          at: new Date(),
        });
        if (outcome.type === 'ERROR') {
          analytics.serviceEvent('ERROR', 'playback', `${outcome.errorCode ?? 'ERROR'}: ${track.title}`);
        }
      },

      onStateChange: (session) => presenter.refresh(session),

      onSettingsChange: (session) => {
        settings.save(this.guildInfo(session.guildId), {
          volume: session.volume,
          loopMode: session.loopMode,
        });
      },

      onQueueFinished: (session) => {
        presenter.queueFinished(session);
        this.clearTimer(this.idleTimers, session.guildId);
        const timer = setTimeout(() => {
          this.idleTimers.delete(session.guildId);
          const current = this.deps.sessions.get(session.guildId);
          if (current && current.id === session.id && current.current === null) void current.end('idle');
        }, this.deps.config.idleLeaveSeconds * 1000);
        timer.unref();
        this.idleTimers.set(session.guildId, timer);
      },

      onNotice: (session, message) => {
        void this.sendNotice(session, message);
      },

      onSessionEnd: (session, reason) => {
        this.clearTimer(this.idleTimers, session.guildId);
        this.clearTimer(this.aloneTimers, session.guildId);
        void synced.stopGuild(session.guildId, 'Session ended');
        presenter.sessionEnded(session, reason);
        analytics.sessionEnded(session.id);
        this.deps.sessions.remove(session as GuildSession);
        void this.deps.lavalink.leave(session.guildId);
        log.info({ guildId: session.guildId, sessionId: session.shortId, reason }, 'Session ended');
      },
    };
  }

  private async sendNotice(session: GuildSessionView, message: string): Promise<void> {
    try {
      const channel = this.deps.client.channels.cache.get(session.textChannelId);
      if (channel?.isTextBased() && channel.isSendable()) {
        await channel.send({ embeds: [noticeEmbed(message)], allowedMentions: { parse: [] } });
      }
    } catch (error) {
      log.warn({ err: error instanceof Error ? error.message : String(error) }, 'Could not send notice');
    }
  }
}
