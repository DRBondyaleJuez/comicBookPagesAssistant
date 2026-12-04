import { chapterCommands } from './handlers/chapter';
import { pageCommands } from './handlers/page';
import { projectCommands } from './handlers/project';
import { registerCommands } from './registry';

registerCommands([...projectCommands, ...chapterCommands, ...pageCommands]);

export * from './handlers/chapter';
export * from './handlers/page';
export * from './handlers/project';
export { getCommand, listCommandTypes } from './registry';
export * from './store';
export * from './types';
