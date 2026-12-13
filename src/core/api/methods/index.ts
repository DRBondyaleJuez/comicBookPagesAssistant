import { appMethods } from './app';
import { contentActions } from './content';
import { layoutActions } from './layout';
import { queries } from './queries';
import { storyActions } from './story';

/** Every method of the automation API, by name. */
export const METHODS = {
  ...queries,
  ...storyActions,
  ...layoutActions,
  ...contentActions,
  ...appMethods,
};
export type Methods = typeof METHODS;
export type MethodName = keyof Methods;

export const METHOD_NAMES = Object.keys(METHODS) as MethodName[];
