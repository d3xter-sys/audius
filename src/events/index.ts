import { ActivityType, Events, type Client } from 'discord.js';
import type { CommandDispatcher } from '../commands/dispatcher.js';
import type { Services } from '../commands/types.js';
import { childLogger } from '../logging/logger.js';
import { errorMessage } from '../utils/errors.js';
import type { InteractionHandler } from './interactionCreate.js';

const log = childLogger('discord');

export interface EventDeps {
  client: Client;
  services: Services;
  dispatcher: CommandDispatcher;
  interactions: InteractionHandler;
}

/** Wires all gateway events. Handlers never throw into discord.js. */
export function registerEvents({ client, services, dispatcher, interactions }: EventDeps): void {
  const { analytics, music, config } = services;

  client.once(Events.ClientReady, (ready) => {
    log.info({ user: ready.user.tag, guilds: ready.guilds.cache.size }, 'Discord client ready');
    ready.user.setPresence({
      // Custom status text (Discord shows `state` as-is; @mentions are not clickable in statuses).
      activities: [{ name: 'Custom Status', state: config.statusText, type: ActivityType.Custom }],
      status: 'online',
    });
    for (const guild of ready.guilds.cache.values()) {
      analytics.guildSeen({ id: guild.id, name: guild.name, iconHash: guild.icon }, true);
    }
    analytics.serviceEvent('INFO', 'gateway', `Ready in ${ready.guilds.cache.size} servers`);
  });

  client.on(Events.MessageCreate, (message) => {
    dispatcher.handle(message).catch((error: unknown) => {
      log.error({ err: errorMessage(error) }, 'Unhandled command dispatch error');
    });
  });

  client.on(Events.InteractionCreate, (interaction) => {
    interactions.handle(interaction).catch((error: unknown) => {
      log.error({ err: errorMessage(error) }, 'Unhandled interaction error');
    });
  });

  client.on(Events.VoiceStateUpdate, (oldState, newState) => {
    try {
      const guildId = newState.guild.id;
      const session = music.sessions.get(guildId);
      if (!session) return;

      if (newState.id === client.user?.id) {
        if (!newState.channelId) {
          void session.end('disconnected');
          return;
        }
        if (newState.channelId !== session.voiceChannelId) music.botMoved(guildId, newState.channelId);
      }

      const channel = newState.guild.channels.cache.get(session.voiceChannelId);
      if (channel?.isVoiceBased()) {
        const humans = channel.members.filter((m) => !m.user.bot).size;
        music.checkAlone(guildId, humans);
      }
      void oldState;
    } catch (error) {
      log.error({ err: errorMessage(error) }, 'voiceStateUpdate failed');
    }
  });

  client.on(Events.GuildCreate, (guild) => {
    analytics.guildSeen({ id: guild.id, name: guild.name, iconHash: guild.icon }, true);
  });

  client.on(Events.GuildDelete, (guild) => {
    if (!guild.available) return; // temporary outage, not a removal
    analytics.guildSeen({ id: guild.id, name: guild.name, iconHash: guild.icon }, false);
    const session = music.sessions.get(guild.id);
    if (session) void session.end('disconnected');
  });

  client.on(Events.GuildUpdate, (_old, guild) => {
    analytics.guildSeen({ id: guild.id, name: guild.name, iconHash: guild.icon }, true);
  });

  client.on(Events.ShardDisconnect, (event, shardId) => {
    log.warn({ shardId, code: event.code }, 'Gateway disconnected');
    analytics.serviceEvent('WARN', 'gateway', `Shard ${shardId} disconnected (code ${event.code})`);
  });
  client.on(Events.ShardReconnecting, (shardId) => {
    log.warn({ shardId }, 'Gateway reconnecting');
  });
  client.on(Events.ShardResume, (shardId, replayed) => {
    log.info({ shardId, replayed }, 'Gateway resumed');
    analytics.serviceEvent('INFO', 'gateway', `Shard ${shardId} resumed`);
  });
  client.on(Events.ShardError, (error, shardId) => {
    log.error({ shardId, err: error.message }, 'Gateway error');
    analytics.serviceEvent('ERROR', 'gateway', `Shard ${shardId} error: ${error.message}`);
  });
  client.on(Events.Error, (error) => {
    log.error({ err: error.message }, 'Discord client error');
  });
  client.on(Events.Warn, (message) => log.warn(message));
}
