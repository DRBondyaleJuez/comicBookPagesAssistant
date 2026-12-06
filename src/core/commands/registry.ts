import { CommandError, type CommandDefinition } from './types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDefinition = CommandDefinition<string, any, any>;

const registry = new Map<string, AnyDefinition>();

export function registerCommands(defs: readonly AnyDefinition[]): void {
  for (const def of defs) {
    if (registry.has(def.type)) throw new Error(`Command ${def.type} is already registered`);
    registry.set(def.type, def);
  }
}

export function getCommand(type: string): AnyDefinition {
  const def = registry.get(type);
  if (!def) throw new CommandError('unknown-command', `Unknown command type "${type}"`);
  return def;
}

export function listCommandTypes(): string[] {
  return [...registry.keys()].sort();
}
