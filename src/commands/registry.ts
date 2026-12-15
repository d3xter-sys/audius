import type { Command } from './types.js';

export class CommandRegistry {
  private readonly byName = new Map<string, Command>();
  private readonly commands: Command[] = [];

  register(command: Command): void {
    const names = [command.name, ...(command.aliases ?? [])].map((n) => n.toLowerCase());
    for (const name of names) {
      if (this.byName.has(name)) throw new Error(`Duplicate command name or alias: ${name}`);
    }
    for (const name of names) this.byName.set(name, command);
    this.commands.push(command);
  }

  find(name: string): Command | undefined {
    return this.byName.get(name.toLowerCase());
  }

  list(): readonly Command[] {
    return this.commands;
  }
}
