import { getContext, setContext } from 'svelte';
import { projectWeight, type PageWeight, type ProjectWeight } from '@core/metrics';
import type { PageId } from '@core/model';
import type { DocumentState } from './document.svelte';

/**
 * The comic's weight, recomputed a moment after edits stop (it walks every
 * page), for the status bar chip, the page sorter and the weight dashboard.
 */
export class WeightState {
  weight = $state.raw<ProjectWeight | null>(null);
  // Rebuilt whole each time, never mutated.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  readonly pages = $derived(new Map<PageId, PageWeight>(this.weight?.pages.map((p) => [p.pageId, p]) ?? []));
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly doc: DocumentState) {
    this.weight = projectWeight(doc.project);
    $effect(() => {
      const project = this.doc.project;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => (this.weight = projectWeight(project)), 250);
      return () => clearTimeout(this.timer);
    });
  }
}

const KEY = Symbol('weight');

export function setWeightContext(state: WeightState): WeightState {
  return setContext(KEY, state);
}

export function getWeightContext(): WeightState {
  const state = getContext<WeightState | undefined>(KEY);
  if (!state) throw new Error('getWeightContext() called outside an editor');
  return state;
}
