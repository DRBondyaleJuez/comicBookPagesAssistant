<script lang="ts">
  import { tr } from '@ui/i18n';
  import { keymap } from '../stores/keymap.svelte';
  import AlignCenterHorizontal from '@lucide/svelte/icons/align-center-horizontal';
  import AlignCenterVertical from '@lucide/svelte/icons/align-center-vertical';
  import AlignEndHorizontal from '@lucide/svelte/icons/align-end-horizontal';
  import AlignEndVertical from '@lucide/svelte/icons/align-end-vertical';
  import AlignHorizontalDistributeCenter from '@lucide/svelte/icons/align-horizontal-distribute-center';
  import AlignHorizontalSpaceBetween from '@lucide/svelte/icons/align-horizontal-space-between';
  import AlignStartHorizontal from '@lucide/svelte/icons/align-start-horizontal';
  import AlignStartVertical from '@lucide/svelte/icons/align-start-vertical';
  import AlignVerticalDistributeCenter from '@lucide/svelte/icons/align-vertical-distribute-center';
  import AlignVerticalSpaceBetween from '@lucide/svelte/icons/align-vertical-space-between';
  import Group from '@lucide/svelte/icons/group';
  import Ungroup from '@lucide/svelte/icons/ungroup';
  import type { LucideIcon } from '@lucide/svelte';
  import type { AlignEdge, DistributeAxis, DistributeMode } from '@core/geometry';
  import type { Element } from '@core/model';
  import { IconButton, Panel, Select } from '../components';
  import { getEditorContext, type AlignTarget } from '../stores/editor.svelte';
  import { getElementActionsContext } from './elementActions';
  import { elementLabel } from '../lib/layers';

  let { elements }: { elements: Element[] } = $props();

  const editor = getEditorContext();
  const actions = getElementActionsContext();

  const editable = $derived(elements.filter((e) => !e.locked));
  const key = $derived(elements.find((e) => e.id === editor.selectedElementIds[0]));
  /** Aligning to the selection needs two items, to a key object one more than the key. */
  const canAlign = $derived(
    editor.alignTo === 'page' || editor.alignTo === 'live' ? editable.length >= 1 : editable.length >= 2,
  );
  const canDistribute = $derived(
    editor.alignTo === 'page' || editor.alignTo === 'live' ? editable.length >= 2 : editable.length >= 3,
  );
  const hasGroup = $derived(elements.some((e) => e.type === 'group'));

  const targets = $derived([
    { value: 'selection' as const, label: 'Selection' },
    { value: 'page' as const, label: 'Page (trim)' },
    { value: 'live' as const, label: 'Live area' },
    {
      value: 'key' as const,
      label: key ? `Key object: ${elementLabel(key)}` : 'Key object (first selected)',
    },
  ]);

  const ALIGN: { edge: AlignEdge; label: string; icon: LucideIcon }[] = [
    { edge: 'left', label: 'Align left', icon: AlignStartVertical },
    { edge: 'hcenter', label: 'Align horizontal centers', icon: AlignCenterVertical },
    { edge: 'right', label: 'Align right', icon: AlignEndVertical },
    { edge: 'top', label: 'Align top', icon: AlignStartHorizontal },
    { edge: 'vcenter', label: 'Align vertical centers', icon: AlignCenterHorizontal },
    { edge: 'bottom', label: 'Align bottom', icon: AlignEndHorizontal },
  ];

  const DISTRIBUTE: { axis: DistributeAxis; mode: DistributeMode; label: string; icon: LucideIcon }[] = [
    {
      axis: 'horizontal',
      mode: 'spacing',
      label: 'Equal horizontal spacing',
      icon: AlignHorizontalSpaceBetween,
    },
    {
      axis: 'horizontal',
      mode: 'centers',
      label: 'Distribute horizontal centers',
      icon: AlignHorizontalDistributeCenter,
    },
    { axis: 'vertical', mode: 'spacing', label: 'Equal vertical spacing', icon: AlignVerticalSpaceBetween },
    {
      axis: 'vertical',
      mode: 'centers',
      label: 'Distribute vertical centers',
      icon: AlignVerticalDistributeCenter,
    },
  ];
</script>

<Panel title={tr('Arrange')}>
  <div class="stack">
    <Select
      label={tr('Align to')}
      value={editor.alignTo}
      options={targets}
      onchange={(v: AlignTarget) => (editor.alignTo = v)}
    />
    <div class="row" role="group" aria-label={tr('Align')}>
      {#each ALIGN as a (a.edge)}
        <IconButton
          icon={a.icon}
          label={a.label}
          size="sm"
          disabled={!canAlign}
          onclick={() => actions.align(a.edge)}
        />
      {/each}
    </div>
    <div class="row" role="group" aria-label={tr('Distribute')}>
      {#each DISTRIBUTE as d (d.label)}
        <IconButton
          icon={d.icon}
          label={d.label}
          size="sm"
          disabled={!canDistribute}
          onclick={() => actions.distribute(d.axis, d.mode)}
        />
      {/each}
      <span class="spacer"></span>
      <IconButton
        icon={Group}
        label={tr('Group')}
        shortcut={keymap.label('arrange.group')}
        size="sm"
        onclick={() => actions.group()}
      />
      <IconButton
        icon={Ungroup}
        label={tr('Ungroup')}
        shortcut={keymap.label('arrange.ungroup')}
        size="sm"
        disabled={!hasGroup}
        onclick={() => actions.ungroup()}
      />
    </div>
  </div>
</Panel>

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .spacer {
    flex: 1;
  }
</style>
