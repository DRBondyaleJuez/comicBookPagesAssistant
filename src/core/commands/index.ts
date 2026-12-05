import { chapterCommands } from './handlers/chapter';
import { elementCommands } from './handlers/element';
import { pageCommands } from './handlers/page';
import { guideCommands } from './handlers/guide';
import { projectCommands } from './handlers/project';
import { registerCommands } from './registry';

registerCommands([
  ...projectCommands,
  ...chapterCommands,
  ...pageCommands,
  ...guideCommands,
  ...elementCommands,
]);

export * from './handlers/chapter';
export * from './handlers/element';
export * from './handlers/guide';
export * from './handlers/page';
export * from './handlers/project';
export { getCommand, listCommandTypes } from './registry';
export * from './store';
export * from './types';
