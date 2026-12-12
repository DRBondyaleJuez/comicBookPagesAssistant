import { chapterCommands } from './handlers/chapter';
import { elementCommands } from './handlers/element';
import { groupCommands } from './handlers/group';
import { pageCommands } from './handlers/page';
import { guideCommands } from './handlers/guide';
import { layoutCommands } from './handlers/layout';
import { projectCommands } from './handlers/project';
import { templateCommands } from './handlers/templates';
import { shapeCommands } from './handlers/shapes';
import { assetCommands } from './handlers/assets';
import { imageCommands } from './handlers/images';
import { textCommands } from './handlers/text';
import { balloonCommands } from './handlers/balloons';
import { containmentCommands } from './handlers/containment';
import { sfxCommands } from './handlers/sfx';
import { fxCommands } from './handlers/fx';
import { letteringCommands } from './handlers/lettering';
import { exportCommands } from './handlers/export';
import { fileCommands } from './handlers/files';
import { fillCommands } from './handlers/fill';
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
  ...shapeCommands,
  ...assetCommands,
  ...imageCommands,
  ...textCommands,
  ...balloonCommands,
  ...containmentCommands,
  ...sfxCommands,
  ...fxCommands,
  ...letteringCommands,
  ...exportCommands,
  ...fileCommands,
  ...fillCommands,
]);

export * from './handlers/chapter';
export * from './handlers/element';
export * from './handlers/group';
export * from './handlers/guide';
export * from './handlers/layout';
export * from './handlers/page';
export * from './handlers/project';
export * from './handlers/templates';
export * from './handlers/shapes';
export * from './handlers/assets';
export * from './handlers/images';
export * from './handlers/fill';
export * from './handlers/text';
export * from './handlers/balloons';
export * from './handlers/containment';
export * from './handlers/sfx';
export * from './handlers/fx';
export * from './handlers/lettering';
export { getCommand, listCommandTypes } from './registry';
export * from './store';
export * from './types';
export * from './handlers/export';
export * from './handlers/files';
