import { chapterCommands } from './handlers/chapter';
import { elementCommands } from './handlers/element';
import { groupCommands } from './handlers/group';
import { pageCommands } from './handlers/page';
import { guideCommands } from './handlers/guide';
import { layoutCommands } from './handlers/layout';
import { projectCommands } from './handlers/project';
import { templateCommands } from './handlers/templates';
import { registerCommands } from './registry';

registerCommands([
  ...projectCommands,
  ...chapterCommands,
  ...pageCommands,
  ...guideCommands,
  ...elementCommands,
  ...groupCommands,
  ...layoutCommands,
  ...templateCommands,
]);

export * from './handlers/chapter';
export * from './handlers/element';
export * from './handlers/group';
export * from './handlers/guide';
export * from './handlers/layout';
export * from './handlers/page';
export * from './handlers/project';
export * from './handlers/templates';
export { getCommand, listCommandTypes } from './registry';
export * from './store';
export * from './types';
