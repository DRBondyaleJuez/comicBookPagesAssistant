<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Circle from '@lucide/svelte/icons/circle';
  import Eye from '@lucide/svelte/icons/eye';
  import Zap from '@lucide/svelte/icons/zap';
  import Sparkles from '@lucide/svelte/icons/sparkles';
  import EyeOff from '@lucide/svelte/icons/eye-off';
  import Group from '@lucide/svelte/icons/group';
  import Image from '@lucide/svelte/icons/image';
  import LayoutPanelTop from '@lucide/svelte/icons/layout-panel-top';
  import Lock from '@lucide/svelte/icons/lock';
  import LockOpen from '@lucide/svelte/icons/lock-open';
  import MessageCircle from '@lucide/svelte/icons/message-circle';
  import PaintBucket from '@lucide/svelte/icons/paint-bucket';
  import Pentagon from '@lucide/svelte/icons/pentagon';
  import Spline from '@lucide/svelte/icons/spline';
  import Square from '@lucide/svelte/icons/square';
  import Star from '@lucide/svelte/icons/star';
  import Type from '@lucide/svelte/icons/type';
  import type { LucideIcon } from '@lucide/svelte';
  import { placeElements } from '@core/commands';
  import { fillColor } from '@canvas/elements';
  import { fillCss } from '@core/fill';
  import type { Element, ElementId, Fill } from '@core/model';
  import { ContextMenu, tooltip, type MenuItem } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import { getElementActionsContext } from '../editor/elementActions';
  import { elementMenuItems } from '../editor/elementMenu';
  import {
    SECTION_LABELS,
    ancestorsOf,
    dropPosition,
    dropTarget,
    elementLabel,
    layerRows,
    type DropPosition,
    type LayerRow,
    type LayerSection,
  } from '../lib/layers';

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const actions = getElementActionsContext();
  const id = $props.id();

  let collapsed = $state<LayerSection[]>([]);
  let renaming = $state<{ id: ElementId; draft: string } | null>(null);
  let anchor = $state<ElementId | null>(null);
  let drag = $state<{ ids: ElementId[] } | null>(null);
  let drop = $state<{ key: string; position: DropPosition } | null>(null);
  let menu = $state({ open: false, x: 0, y: 0 });
  let treeEl: HTMLDivElement | undefined = $state();

  const page = $derived(editor.currentPageId ? doc.project.pages[editor.currentPageId] : undefined);
  const selected = $derived(new Set(editor.selectedElementIds));
  const rows = $derived(page ? layerRows(page, new Set(editor.expandedGroups), new Set(collapsed)) : []);
  const elementRows = $derived(
    rows.filter((r): r is Extract<LayerRow, { kind: 'element' }> => r.kind === 'element'),
  );
  /** The row that keyboard navigation moves from. */
  const active = $derived(elementRows.find((r) => r.element.id === editor.selectedElementIds.at(-1)) ?? null);

  // Show selected elements: open the groups that hold them.
  $effect(() => {
    if (!page) return;
    const needed = editor.selectedElementIds.flatMap((sid) => ancestorsOf(page.elements, sid));
    const missing = needed.filter((g) => !editor.expandedGroups.includes(g));
    if (missing.length) editor.expandedGroups = [...editor.expandedGroups, ...missing];
  });

  $effect(() => {
    const key = active?.key;
    if (key) treeEl?.querySelector(`[data-key="${key}"]`)?.scrollIntoView({ block: 'nearest' });
  });

  const SHAPE_ICONS: Record<string, LucideIcon> = {
    rect: Square,
    ellipse: Circle,
    polygon: Pentagon,
    star: Star,
    path: Spline,
  };

  function iconFor(e: Element): LucideIcon {
    switch (e.type) {
      case 'shape':
        return SHAPE_ICONS[e.shape] ?? Square;
      case 'image':
        return Image;
      case 'text':
        return Type;
      case 'balloon':
        return MessageCircle;
      case 'sfx':
        return Zap;
      case 'fx':
        return Sparkles;
      case 'group':
        return Group;
    }
  }

  const fillBackground = (fill: Fill) => fillCss(fill) ?? fillColor(fill);

  function swatch(e: Element): string | undefined {
    if (e.type === 'shape' || e.type === 'balloon') return fillBackground(e.fill);
    if (e.type === 'text') return e.style.color;
    if (e.type === 'sfx') return fillCss(e.fill);
    return undefined;
  }

  function toggleExpanded(gid: ElementId) {
    editor.expandedGroups = editor.expandedGroups.includes(gid)
      ? editor.expandedGroups.filter((g) => g !== gid)
      : [...editor.expandedGroups, gid];
  }

  function toggleSection(section: LayerSection) {
    collapsed = collapsed.includes(section)
      ? collapsed.filter((s) => s !== section)
      : [...collapsed, section];
  }

  function select(eid: ElementId, mods: { shift: boolean; toggle: boolean }) {
    const order = elementRows.map((r) => r.element.id);
    if (mods.shift && anchor && order.includes(anchor)) {
      const a = order.indexOf(anchor);
      const b = order.indexOf(eid);
      editor.selectElements(order.slice(Math.min(a, b), Math.max(a, b) + 1));
      return;
    }
    if (mods.toggle) {
      editor.selectElements(
        selected.has(eid)
          ? editor.selectedElementIds.filter((s) => s !== eid)
          : [...editor.selectedElementIds, eid],
      );
    } else {
      editor.selectElements([eid]);
    }
    anchor = eid;
  }

  function onrowclick(e: MouseEvent, eid: ElementId) {
    select(eid, { shift: e.shiftKey, toggle: e.ctrlKey || e.metaKey });
    treeEl?.focus({ preventScroll: true });
  }

  function startRename(eid: ElementId) {
    const row = elementRows.find((r) => r.element.id === eid);
    if (row) renaming = { id: eid, draft: row.element.name || elementLabel(row.element) };
  }

  function commitRename() {
    if (!renaming) return;
    const row = elementRows.find((r) => r.element.id === renaming!.id);
    const draft = renaming.draft.trim();
    if (row && draft !== row.element.name && draft !== elementLabel(row.element))
      actions.rename(renaming.id, draft);
    renaming = null;
    treeEl?.focus({ preventScroll: true });
  }

  function focusOnMount(el: HTMLInputElement) {
    el.focus();
    el.select();
  }

  function onkeydown(e: KeyboardEvent) {
    if (renaming) return;
    const list = elementRows;
    const i = active ? list.indexOf(active) : -1;
    const mods = { shift: e.shiftKey, toggle: false };
    const go = (j: number) => {
      const row = list[Math.max(0, Math.min(list.length - 1, j))];
      if (row) select(row.element.id, mods);
    };
    switch (e.key) {
      case 'ArrowDown':
        go(i + 1);
        break;
      case 'ArrowUp':
        go(i < 0 ? list.length - 1 : i - 1);
        break;
      case 'Home':
        go(0);
        break;
      case 'End':
        go(list.length - 1);
        break;
      case 'ArrowRight':
        if (active?.element.type === 'group' && !active.expanded) toggleExpanded(active.element.id);
        else return;
        break;
      case 'ArrowLeft':
        if (active?.element.type === 'group' && active.expanded) toggleExpanded(active.element.id);
        else if (active?.parentId) select(active.parentId, { shift: false, toggle: false });
        else return;
        break;
      case 'F2':
        if (active) startRename(active.element.id);
        break;
      case 'Delete':
      case 'Backspace':
        actions.delete();
        break;
      case 'Escape':
        actions.clear();
        break;
      default:
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
          editor.selectElements(elementRows.filter((r) => !r.element.locked).map((r) => r.element.id));
          break;
        }
        return;
    }
    e.preventDefault();
  }

  // ---------- drag and drop ----------

  function ondragstart(e: DragEvent, eid: ElementId) {
    const ids = selected.has(eid) ? actions.selected : [eid];
    if (!selected.has(eid)) editor.selectElements([eid]);
    drag = { ids };
    e.dataTransfer?.setData('application/x-cbpm-layers', ids.join(','));
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
  }

  function ondragover(e: DragEvent, row: LayerRow) {
    if (!drag) return;
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    const position = dropPosition(row, (e.clientY - r.top) / r.height);
    if (!position || !dropTarget(row, position, drag.ids)) {
      drop = null;
      return;
    }
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    drop = { key: row.key, position };
  }

  function ondrop(e: DragEvent, row: LayerRow) {
    e.preventDefault();
    const target = drag && drop?.key === row.key ? dropTarget(row, drop.position, drag.ids) : null;
    if (target && page) doc.run(placeElements, { pageId: page.id, ids: drag!.ids, target });
    drag = null;
    drop = null;
  }

  function ondragend() {
    drag = null;
    drop = null;
  }

  function oncontextmenu(e: MouseEvent, eid: ElementId) {
    e.preventDefault();
    if (!selected.has(eid)) select(eid, { shift: false, toggle: false });
    menu = { open: true, x: e.clientX, y: e.clientY };
  }

  const menuItems = $derived.by((): MenuItem[] => {
    if (!menu.open) return [];
    return [
      ...elementMenuItems(actions),
      { kind: 'separator' },
      { label: 'Rename', shortcut: 'F2', run: () => active && startRename(active.element.id) },
    ];
  });
</script>

{#if page}
  <div
    bind:this={treeEl}
    class="tree"
    role="tree"
    aria-label={tr('Layers')}
    aria-multiselectable="true"
    aria-activedescendant={active ? `${id}-${active.key}` : undefined}
    tabindex="0"
    {onkeydown}
  >
    {#each rows as row (row.key)}
      {#if row.kind === 'section'}
        <div
          class="section"
          class:drop-into={drop?.key === row.key}
          role="treeitem"
          aria-level={1}
          aria-selected="false"
          aria-expanded={!row.collapsed}
          aria-label={tx(SECTION_LABELS[row.section])}
          tabindex="-1"
          ondragover={(e) => ondragover(e, row)}
          ondragleave={() => drop?.key === row.key && (drop = null)}
          ondrop={(e) => ondrop(e, row)}
        >
          <button
            type="button"
            class="chev"
            class:open={!row.collapsed}
            aria-label="{row.collapsed ? tr('Expand') : tr('Collapse')} {tx(SECTION_LABELS[row.section])}"
            aria-expanded={!row.collapsed}
            tabindex="-1"
            onclick={() => toggleSection(row.section)}
          >
            <ChevronRight size={14} aria-hidden="true" />
          </button>
          <span class="section-title">{tx(SECTION_LABELS[row.section])}</span>
          <span class="count">{row.count}</span>
        </div>
      {:else if row.kind === 'element'}
        {@const e = row.element}
        {@const Icon = iconFor(e)}
        {@const color = swatch(e)}
        <!-- Keyboard input goes through the tree (aria-activedescendant). -->
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <div
          id="{id}-{row.key}"
          data-key={row.key}
          class="item"
          class:selected={selected.has(e.id)}
          class:dimmed={row.hidden}
          class:dragging={drag?.ids.includes(e.id)}
          class:drop-before={drop?.key === row.key && drop.position === 'before'}
          class:drop-after={drop?.key === row.key && drop.position === 'after'}
          class:drop-into={drop?.key === row.key && drop.position === 'inside'}
          style:--depth={row.depth}
          role="treeitem"
          aria-level={row.depth + 1}
          aria-selected={selected.has(e.id)}
          aria-expanded={e.type === 'group' ? row.expanded : undefined}
          aria-label={elementLabel(e)}
          tabindex="-1"
          draggable={renaming?.id !== e.id}
          onclick={(ev) => onrowclick(ev, e.id)}
          ondblclick={() => startRename(e.id)}
          oncontextmenu={(ev) => oncontextmenu(ev, e.id)}
          onpointerenter={() => (editor.hoveredElementId = e.id)}
          onpointerleave={() => editor.hoveredElementId === e.id && (editor.hoveredElementId = null)}
          ondragstart={(ev) => ondragstart(ev, e.id)}
          ondragover={(ev) => ondragover(ev, row)}
          ondragleave={() => drop?.key === row.key && (drop = null)}
          ondrop={(ev) => ondrop(ev, row)}
          {ondragend}
        >
          {#if e.type === 'group'}
            <button
              type="button"
              class="chev"
              class:open={row.expanded}
              aria-label="{row.expanded ? tr('Collapse') : tr('Expand')} {elementLabel(e)}"
              tabindex="-1"
              onclick={(ev) => {
                ev.stopPropagation();
                toggleExpanded(e.id);
              }}
            >
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          {:else}
            <span class="chev-space"></span>
          {/if}
          <span class="type"><Icon size={14} aria-hidden="true" /></span>
          <span
            class="thumb"
            class:round={e.type === 'shape' && e.shape === 'ellipse'}
            class:empty={!color}
            style:background={color}
            aria-hidden="true"
          ></span>
          {#if renaming?.id === e.id}
            <input
              class="rename"
              aria-label={tr('Layer name')}
              bind:value={renaming.draft}
              use:focusOnMount
              onclick={(ev) => ev.stopPropagation()}
              onkeydown={(ev) => {
                ev.stopPropagation();
                if (ev.key === 'Enter') commitRename();
                else if (ev.key === 'Escape') {
                  renaming = null;
                  treeEl?.focus({ preventScroll: true });
                }
              }}
              onblur={commitRename}
            />
          {:else}
            <span class="name" class:placeholder={!e.name.trim()}>{elementLabel(e)}</span>
          {/if}
          <button
            type="button"
            class="flag"
            class:on={!e.visible}
            aria-label="{e.visible ? tr('Hide') : tr('Show')} {elementLabel(e)}"
            aria-pressed={!e.visible}
            tabindex="-1"
            use:tooltip={{ text: e.visible ? tr('Hide') : tr('Show') }}
            onclick={(ev) => {
              ev.stopPropagation();
              actions.setFlag([e.id], { visible: !e.visible });
            }}
          >
            {#if e.visible}<Eye size={14} aria-hidden="true" />{:else}<EyeOff
                size={14}
                aria-hidden="true"
              />{/if}
          </button>
          <button
            type="button"
            class="flag"
            class:on={e.locked}
            aria-label="{e.locked ? tr('Unlock') : tr('Lock')} {elementLabel(e)}"
            aria-pressed={e.locked}
            tabindex="-1"
            use:tooltip={{ text: e.locked ? tr('Unlock') : tr('Lock') }}
            onclick={(ev) => {
              ev.stopPropagation();
              actions.setFlag([e.id], { locked: !e.locked });
            }}
          >
            {#if e.locked}<Lock size={14} aria-hidden="true" />{:else}<LockOpen
                size={14}
                aria-hidden="true"
              />{/if}
          </button>
        </div>
      {:else if row.kind === 'panel'}
        <div
          class="item static"
          style:--depth={1}
          role="treeitem"
          aria-level={2}
          aria-selected="false"
          tabindex="-1"
        >
          <span class="chev-space"></span>
          <span class="type"><LayoutPanelTop size={14} aria-hidden="true" /></span>
          <span
            class="thumb"
            class:empty={!fillBackground(row.panel.fill)}
            style:background={fillBackground(row.panel.fill)}
            aria-hidden="true"
          ></span>
          <span class="name">{tr('Panel {0}', row.index + 1)}</span>
        </div>
      {:else}
        <div
          class="item static background"
          role="treeitem"
          aria-level={2}
          aria-selected="false"
          tabindex="-1"
        >
          <span class="chev-space"></span>
          <span class="type"><PaintBucket size={14} aria-hidden="true" /></span>
          <span
            class="thumb"
            class:empty={!fillBackground(row.fill)}
            style:background={fillBackground(row.fill)}
            aria-hidden="true"
          ></span>
          <span class="name">{tr('Background')}</span>
        </div>
      {/if}
    {/each}
    {#if !page.elements.length}
      <p class="hint">{tr('Shapes, images and text you add appear here. Drag rows to restack them.')}</p>
    {/if}
  </div>
  <ContextMenu bind:open={menu.open} x={menu.x} y={menu.y} items={menuItems} label={tr('Layer actions')} />
{/if}

<style>
  .tree {
    display: flex;
    flex-direction: column;
    padding: var(--space-3) 0 var(--space-6);
    font-size: var(--text-sm);
    outline: none;
  }
  .tree:focus-visible {
    box-shadow: inset 0 0 0 2px var(--color-focus);
  }
  .section {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    height: 28px;
    margin-top: var(--space-3);
    padding: 0 var(--space-5) 0 var(--space-3);
    font-size: var(--text-xs);
    font-weight: var(--weight-semibold);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--color-text-muted);
  }
  .section-title {
    flex: 1;
  }
  .section.drop-into {
    background: var(--color-accent-soft);
    box-shadow: inset 0 0 0 1px var(--color-accent);
  }
  .count {
    font-variant-numeric: tabular-nums;
    color: var(--color-text-subtle);
  }
  .item {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    height: 30px;
    padding: 0 var(--space-4) 0 calc(var(--space-3) + (var(--depth) - 1) * 16px);
    cursor: default;
    user-select: none;
  }
  .item:not(.static):hover {
    background: var(--color-surface-2);
  }
  .item.selected,
  .item.selected:hover {
    background: var(--color-accent-soft);
  }
  .tree:focus-visible .item.selected {
    box-shadow: inset 2px 0 0 var(--color-accent);
  }
  .item.dimmed .name,
  .item.dimmed .thumb,
  .item.dimmed .type {
    opacity: 0.45;
  }
  .item.dragging {
    opacity: 0.4;
  }
  .item.drop-before::before,
  .item.drop-after::after {
    content: '';
    position: absolute;
    left: calc(var(--space-3) + (var(--depth) - 1) * 16px);
    right: var(--space-3);
    height: 2px;
    border-radius: 1px;
    background: var(--color-accent);
    pointer-events: none;
  }
  .item.drop-before::before {
    top: -1px;
  }
  .item.drop-after::after {
    bottom: -1px;
  }
  .item.drop-into {
    background: var(--color-accent-soft);
    box-shadow: inset 0 0 0 1px var(--color-accent);
  }
  .item.static {
    color: var(--color-text-muted);
  }
  .item.background {
    margin-top: var(--space-3);
    --depth: 1;
  }
  .chev,
  .chev-space {
    flex: none;
    width: 18px;
    height: 18px;
  }
  .chev {
    display: inline-grid;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text-subtle);
    cursor: pointer;
  }
  .chev :global(svg) {
    transition: transform var(--duration-normal) var(--ease-out);
  }
  .chev.open :global(svg) {
    transform: rotate(90deg);
  }
  .chev:hover {
    color: var(--color-text);
  }
  .type {
    display: inline-flex;
    flex: none;
    color: var(--color-text-subtle);
  }
  .thumb {
    flex: none;
    width: 18px;
    height: 14px;
    border-radius: 2px;
    box-shadow: inset 0 0 0 1px var(--color-border-strong);
  }
  .thumb.round {
    border-radius: 50%;
  }
  .thumb.empty {
    background: repeating-linear-gradient(45deg, transparent 0 3px, var(--color-border) 3px 4px);
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name.placeholder {
    color: var(--color-text-muted);
  }
  .rename {
    flex: 1;
    min-width: 0;
    height: 22px;
    padding: 0 var(--space-2);
    border: 1px solid var(--color-accent);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
    font: inherit;
    color: var(--color-text);
  }
  .flag {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 22px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text-subtle);
    opacity: 0;
    cursor: pointer;
  }
  .item:hover .flag,
  .flag.on,
  .flag:focus-visible {
    opacity: 1;
  }
  .flag.on {
    color: var(--color-text-muted);
  }
  .flag:hover {
    background: var(--color-surface-3);
    color: var(--color-text);
  }
  .hint {
    padding: var(--space-5) var(--space-6);
    color: var(--color-text-subtle);
    font-size: var(--text-sm);
  }
</style>
