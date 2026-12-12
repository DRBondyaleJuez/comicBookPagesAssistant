<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import GripVertical from '@lucide/svelte/icons/grip-vertical';
  import Plus from '@lucide/svelte/icons/plus';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import {
    ADJUSTMENT_DEFS,
    CATEGORY_LABELS,
    moveItem,
    type AdjustmentCategory,
    type ParamValue,
  } from '@core/imaging';
  import type { Adjustment, AdjustmentId, AdjustmentType } from '@core/model';
  import { Button, ContextMenu, IconButton, Toggle, type MenuItem } from '../components';
  import AdjustmentControls from './AdjustmentControls.svelte';
  import type { Picking } from './picking';

  interface Props {
    adjustments: Adjustment[];
    picking: Picking | null;
    expanded: AdjustmentId[];
    onchange: (list: Adjustment[]) => void;
    onadd: (type: AdjustmentType) => void;
    onpick: (picking: Picking | null) => void;
    onexpand: (ids: AdjustmentId[]) => void;
  }

  let { adjustments, picking, expanded, onchange, onadd, onpick, onexpand }: Props = $props();

  // Categorized add menu
  let menu = $state({ open: false, x: 0, y: 0 });
  const menuItems = $derived.by((): MenuItem[] => {
    const items: MenuItem[] = [];
    for (const category of Object.keys(CATEGORY_LABELS) as AdjustmentCategory[]) {
      const defs = Object.values(ADJUSTMENT_DEFS).filter((d) => d!.category === category);
      if (!defs.length) continue;
      if (items.length) items.push({ kind: 'separator' });
      items.push({ kind: 'label', label: CATEGORY_LABELS[category] });
      for (const d of defs) items.push({ label: d!.label, run: () => onadd(d!.type) });
    }
    return items;
  });
  function openMenu(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu = { open: true, x: r.left, y: r.bottom + 4 };
  }

  function replace(id: AdjustmentId, fn: (a: Adjustment) => Adjustment) {
    onchange(adjustments.map((a) => (a.id === id ? fn(a) : a)));
  }
  function setParams(id: AdjustmentId, params: Record<string, ParamValue>) {
    replace(id, (a) => ({ ...a, params: { ...a.params, ...params } }));
  }
  function remove(id: AdjustmentId) {
    onchange(adjustments.filter((a) => a.id !== id));
    if (picking?.adjustmentId === id) onpick(null);
  }
  function toggleExpanded(id: AdjustmentId) {
    onexpand(expanded.includes(id) ? expanded.filter((x) => x !== id) : [...expanded, id]);
  }
  function move(from: number, to: number) {
    if (to < 0 || to >= adjustments.length || from === to) return;
    onchange(moveItem(adjustments, from, to));
  }

  // Drag to reorder (by the header row)
  let dragging = $state<number | null>(null);
  let over = $state<number | null>(null);
  function ondrop(i: number) {
    if (dragging !== null) move(dragging, i);
    dragging = over = null;
  }

  function gripKey(e: KeyboardEvent, i: number) {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const id = adjustments[i]?.id;
      move(i, e.key === 'ArrowUp' ? i - 1 : i + 1);
      // Keep focus on the moved step's grip.
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-grip="${id}"]`)?.focus());
    }
  }
</script>

<div class="stack-panel">
  <Button icon={Plus} size="sm" aria-haspopup="menu" onclick={openMenu}>{tr('Add adjustment')}</Button>
  <ol class="stack" aria-label={tr('Adjustments')}>
    {#each adjustments as adj, i (adj.id)}
      {@const def = ADJUSTMENT_DEFS[adj.type]}
      {@const label = tx(def?.label ?? adj.type)}
      {@const open = expanded.includes(adj.id)}
      <li
        class="step"
        class:off={!adj.enabled}
        class:over={over === i && dragging !== null && dragging !== i}
        ondragover={(e) => {
          if (dragging === null) return;
          e.preventDefault();
          over = i;
        }}
        ondragleave={() => over === i && (over = null)}
        ondrop={(e) => {
          e.preventDefault();
          ondrop(i);
        }}
      >
        <div
          class="step-head"
          role="group"
          aria-label={label}
          draggable="true"
          ondragstart={(e) => {
            dragging = i;
            e.dataTransfer?.setData('text/plain', adj.id);
            if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
          }}
          ondragend={() => (dragging = over = null)}
        >
          <button
            type="button"
            class="grip"
            data-grip={adj.id}
            aria-label={tr('Move {0} (arrow keys)', label)}
            onkeydown={(e) => gripKey(e, i)}
          >
            <GripVertical size={14} aria-hidden="true" />
          </button>
          <button type="button" class="title" aria-expanded={open} onclick={() => toggleExpanded(adj.id)}>
            {#if open}<ChevronDown size={14} aria-hidden="true" />{:else}<ChevronRight
                size={14}
                aria-hidden="true"
              />{/if}
            {label}
          </button>
          <Toggle
            label={tr('{0} on', label)}
            hideLabel
            checked={adj.enabled}
            onchange={(enabled) => replace(adj.id, (a) => ({ ...a, enabled }))}
          />
          <IconButton
            icon={Trash2}
            size="sm"
            label={tr('Remove {0}', label)}
            onclick={() => remove(adj.id)}
          />
        </div>
        {#if open}
          <AdjustmentControls
            adjustment={adj}
            {picking}
            onchange={(params) => setParams(adj.id, params)}
            {onpick}
          />
        {/if}
      </li>
    {:else}
      <li class="empty">
        {tr('No adjustments yet. Add one or pick a preset; the original image is never changed.')}
      </li>
    {/each}
  </ol>
</div>

<ContextMenu bind:open={menu.open} x={menu.x} y={menu.y} items={menuItems} label={tr('Add adjustment')} />

<style>
  .stack-panel {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-height: 0;
  }
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .step {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: var(--space-3) var(--space-4) var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
  }
  .step.over {
    border-color: var(--color-accent);
    box-shadow: 0 0 0 2px var(--color-accent-soft);
  }
  .step.off .title {
    color: var(--color-text-subtle);
  }
  .step-head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .grip {
    display: grid;
    place-items: center;
    padding: var(--space-2);
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--color-text-subtle);
    cursor: grab;
  }
  .grip:focus-visible {
    outline: 2px solid var(--color-focus);
  }
  .title {
    flex: 1;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) 0;
    border: 0;
    background: none;
    color: var(--color-text);
    font: inherit;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
  }
  .empty {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
</style>
