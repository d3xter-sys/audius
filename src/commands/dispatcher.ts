import { PermissionFlagsBits, type Message, type MessageCreateOptions } from 'discord.js';
import { childLogger } from '../logging/logger.js';
import { errorEmbed } from '../ui/embeds.js';
import { UserError, errorMessage, isDiscordGoneError, isUserError } from '../utils/errors.js';
import { CooldownGate } from '../utils/mutex.js';
import { parseCommand } from './parser.js';
import type { CommandContext, Services } from './types.js';

const log = childLogger('commands');

/** Minimum time between two commands from the same user. */
const USER_COOLDOWN_MS = 1000;

/**
 * Turns MessageCreate events into command executions. Only prefix commands are supported:
 * there is no slash-command, application-command or hybrid-command handling anywhere.
 */
export class CommandDispatcher {
  private readonly gate = new CooldownGate();

  constructor(private readonly services: Services) {}

  async handle(message: Message): Promise<void> {
    if (message.author.bot || message.webhookId || message.system || message.content.length === 0) return;

    const prefix = this.services.config.prefix;
    const parsed = parseCommand(message.content, prefix);
    if (!parsed) return;

    // Unknown commands are ignored on purpose: other bots commonly share the "!" prefix.
    const command = this.services.registry.find(parsed.name);
    if (!command) return;

    if (message.inGuild()) {
      const me = message.guild.members.me;
      const perms = me ? message.channel.permissionsFor(me) : null;
      if (perms && !perms.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
        log.debug({ guildId: message.guildId, channelId: message.channelId }, 'No permission to respond here');
        return;
      }
      if (perms && !perms.has(PermissionFlagsBits.EmbedLinks)) {
        await message.channel
          .send('I need the **Embed Links** permission in this channel to respond.')
          .catch(() => undefined);
        return;
      }
    }

    if (!this.gate.tryAcquire(message.author.id, USER_COOLDOWN_MS)) return;

    const ctx: CommandContext = {
      message,
      commandName: parsed.name,
      prefix,
      args: parsed.args,
      rawArgs: parsed.rawArgs,
      services: this.services,
      reply: (options) => this.reply(message, options),
    };

    const started = performance.now();
    let success = true;
    let errorCode: string | undefined;

    try {
      if (command.guildOnly && !message.inGuild()) {
        throw new UserError('This command only works inside a server.', 'GUILD_ONLY');
      }
      await command.execute(ctx);
    } catch (error) {
      success = false;
      if (isUserError(error)) {
        errorCode = error.code;
        await ctx.reply({ embeds: [errorEmbed(error.message)] }).catch(() => undefined);
      } else {
        errorCode = 'INTERNAL';
        log.error({ command: command.name, guildId: message.guildId, err: error }, 'Command failed');
        this.services.analytics.serviceEvent('ERROR', 'command', `${command.name}: ${errorMessage(error)}`);
        await ctx
          .reply({ embeds: [errorEmbed('Something went wrong on my side. Please try again in a moment.')] })
          .catch(() => undefined);
      }
    } finally {
      this.services.analytics.command({
        guild: message.inGuild()
          ? { id: message.guild.id, name: message.guild.name, iconHash: message.guild.icon }
          : null,
        user: { id: message.author.id, username: message.author.username, avatarHash: message.author.avatar },
        command: command.name,
        success,
        ...(errorCode ? { errorCode } : {}),
        durationMs: performance.now() - started,
        at: new Date(),
      });
    }
  }

  private async reply(message: Message, options: Omit<MessageCreateOptions, 'reply'>): Promise<Message> {
    const payload = { ...options, allowedMentions: { parse: [], repliedUser: false } } as MessageCreateOptions;
    try {
      return await message.reply(payload);
    } catch (error) {
      // The invoking message may have been deleted; fall back to a plain send.
      if (isDiscordGoneError(error) || (error as { code?: number }).code === 50035) {
        if (message.channel.isSendable()) return message.channel.send(payload);
      }
      throw error;
    }
  }
}
