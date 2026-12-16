import { dropCommand } from './general/drop.js';
import { helpCommand } from './general/help.js';
import { pingCommand } from './general/ping.js';
import { totdCommand } from './general/totd.js';
import { lyricsCommand, syncedLyricsCommand } from './music/lyrics.js';
import { nowPlayingCommand } from './music/nowplaying.js';
import { pauseCommand, previousCommand, resumeCommand, skipCommand, skipToCommand, stopCommand } from './music/playback.js';
import { playCommand } from './music/play.js';
import { clearCommand, loopCommand, queueCommand, removeCommand, shuffleCommand } from './music/queue.js';
import { volumeCommand } from './music/volume.js';
import { CommandRegistry } from './registry.js';

/** Builds the registry containing every prefix command. */
export function createCommandRegistry(): CommandRegistry {
  const registry = new CommandRegistry();
  for (const command of [
    playCommand,
    pauseCommand,
    resumeCommand,
    skipCommand,
    previousCommand,
    skipToCommand,
    stopCommand,
    queueCommand,
    nowPlayingCommand,
    loopCommand,
    shuffleCommand,
    removeCommand,
    clearCommand,
    volumeCommand,
    lyricsCommand,
    syncedLyricsCommand,
    helpCommand,
    pingCommand,
    totdCommand,
    dropCommand,
  ]) {
    registry.register(command);
  }
  return registry;
}
