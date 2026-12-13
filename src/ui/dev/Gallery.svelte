<script lang="ts">
  import Copy from '@lucide/svelte/icons/copy';
  import Download from '@lucide/svelte/icons/download';
  import Layers from '@lucide/svelte/icons/layers';
  import MousePointer2 from '@lucide/svelte/icons/mouse-pointer-2';
  import Plus from '@lucide/svelte/icons/plus';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import ErrorBoundary from '../errors/ErrorBoundary.svelte';
  import {
    Button,
    ColorPicker,
    TagInput,
    ContextMenu,
    IconButton,
    Kbd,
    Modal,
    NumberField,
    Panel,
    Select,
    Slider,
    Tabs,
    Toaster,
    Toggle,
    toasts,
    type MenuItem,
  } from '../components';

  const themes = ['dark', 'light'] as const;

  let gutter = $state(4.2);
  let brightness = $state(20);
  let snapping = $state(true);
  let unit = $state<'mm' | 'in' | 'px'>('mm');
  let color = $state('#e2471f');
  let tags = $state(['Ana', 'Rook']);
  let tab = $state<'design' | 'page' | 'layers'>('design');
  let modalOpen = $state(false);
  let broken = $state(false);
  let modalBroken = $state(false);
  const fail = (): string => {
    throw new Error('A failure made on purpose');
  };
  let menu = $state({ open: false, x: 0, y: 0 });

  const menuItems: MenuItem[] = [
    { label: 'Duplicate', icon: Copy, shortcut: 'Ctrl+D', run: () => toasts.show('Duplicated') },
    { label: 'Add page', icon: Plus, run: () => toasts.show('Added') },
    { kind: 'separator' },
    { label: 'Delete', icon: Trash2, danger: true, run: () => toasts.show('Deleted', { kind: 'error' }) },
  ];
</script>

<div class="gallery">
  {#each themes as t (t)}
    <section data-theme={t} class="column">
      <h1>Components · {t}</h1>

      <h2>Buttons</h2>
      <div class="row">
        <Button variant="primary" icon={Download}>Export</Button>
        <Button>Secondary</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="danger" icon={Trash2}>Delete</Button>
        <Button size="sm">Small</Button>
        <Button disabled>Disabled</Button>
      </div>
      <div class="row">
        <IconButton icon={MousePointer2} label="Select" shortcut="V" active />
        <IconButton icon={Layers} label="Layers" />
        <IconButton icon={Plus} label="Add" size="sm" />
        <IconButton icon={Trash2} label="Delete" disabled />
        <span>Press <Kbd>Ctrl</Kbd> + <Kbd>K</Kbd></span>
      </div>

      <h2>Fields</h2>
      <div class="row">
        <NumberField label="Gutter" unit="mm" bind:value={gutter} step={0.5} min={0} />
        <Select
          label="Unit"
          bind:value={unit}
          width="120px"
          options={[
            { value: 'mm', label: 'Millimetres' },
            { value: 'in', label: 'Inches' },
            { value: 'px', label: 'Pixels' },
          ]}
        />
      </div>
      <Slider label="Brightness" bind:value={brightness} min={-100} max={100} defaultValue={0} />
      <Toggle label="Snap to guides" bind:checked={snapping} />
      <ColorPicker label="Panel border" bind:value={color} />
      <TagInput
        label="Characters"
        {tags}
        tone="var(--color-tag-characters)"
        suggest={(q, current) =>
          ['Ana', 'Mira', 'Rook', 'Vex'].filter(
            (t) => !current.includes(t) && t.toLowerCase().includes(q.toLowerCase()),
          )}
        onchange={(next) => (tags = next)}
      />

      <h2>Tabs and panels</h2>
      <Tabs
        label="Demo tabs"
        bind:value={tab}
        tabs={[
          { id: 'design', label: 'Design' },
          { id: 'page', label: 'Page' },
          { id: 'layers', label: 'Layers' },
        ]}
      />
      <div class="card">
        <Panel title="Transform">
          <div class="row">
            <NumberField label="X" unit="mm" value={12} />
            <NumberField label="Y" unit="mm" value={30} />
          </div>
        </Panel>
        <Panel title="Collapsed" open={false}><p>Hidden</p></Panel>
      </div>

      <h2>Overlays</h2>
      <div class="row">
        <Button onclick={() => (modalOpen = true)}>Open modal</Button>
        <Button
          onclick={(e) => {
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            menu = { open: true, x: r.left, y: r.bottom + 4 };
          }}
        >
          Open menu
        </Button>
        <Button onclick={() => toasts.show('Page deleted', { action: { label: 'Undo', run: () => {} } })}>
          Toast with action
        </Button>
        <Button onclick={() => toasts.show('Saved', { kind: 'success' })}>Success toast</Button>
      </div>

      <h2>Errors</h2>
      <div class="card">
        <ErrorBoundary area="demo-{t}" actions={[{ label: 'Fix it', run: () => (broken = false) }]}>
          <div class="row demo">
            {broken ? fail() : 'This part works.'}
            <Button size="sm" onclick={() => (broken = true)}>Break it</Button>
          </div>
        </ErrorBoundary>
      </div>
    </section>
  {/each}
</div>

<Modal bind:open={modalOpen} title="New comic">
  <p>Modals use the native dialog element, so focus and Escape work out of the box.</p>
  <p>{modalBroken ? fail() : ''}</p>
  <Button size="sm" onclick={() => (modalBroken = true)}>Break this dialog</Button>
  {#snippet footer()}
    <Button variant="ghost" onclick={() => (modalOpen = false)}>Cancel</Button>
    <Button variant="primary" onclick={() => (modalOpen = false)}>Create</Button>
  {/snippet}
</Modal>
<ContextMenu bind:open={menu.open} x={menu.x} y={menu.y} items={menuItems} />
<Toaster />

<style>
  .gallery {
    display: grid;
    grid-template-columns: 1fr 1fr;
    min-height: 100%;
  }
  .column {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
    padding: var(--space-9);
    background: var(--color-bg);
    color: var(--color-text);
    color-scheme: inherit;
  }
  h1 {
    font-size: var(--text-2xl);
  }
  h2 {
    margin-top: var(--space-6);
    font-size: var(--text-sm);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--color-text-muted);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: var(--space-5);
  }
  .demo {
    padding: var(--space-5);
  }
  .card {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-surface);
    overflow: hidden;
  }
</style>
