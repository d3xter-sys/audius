import { Client, GatewayIntentBits, Options } from 'discord.js';

/**
 * Creates the Discord client. Intents are the minimum needed for prefix commands and voice:
 * MessageContent is a privileged intent and must be enabled in the Developer Portal.
 */
export function createDiscordClient(): Client {
  return new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.MessageContent,
    ],
    allowedMentions: { parse: [], repliedUser: false },
    makeCache: Options.cacheWithLimits({
      ...Options.DefaultMakeCacheSettings,
      MessageManager: 0,
      ReactionManager: 0,
      GuildMemberManager: { maxSize: 50, keepOverLimit: (member) => member.id === member.client.user.id },
      PresenceManager: 0,
      ThreadManager: 0,
    }),
    sweepers: { ...Options.DefaultSweeperSettings },
  });
}
