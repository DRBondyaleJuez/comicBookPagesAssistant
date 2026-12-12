<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import { PAGE_STATUSES, STATUS_LABELS, projectStats } from '@core/model';
  import { tooltip } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';

  const doc = getDocumentContext();
  const stats = $derived(projectStats(doc.project));
  const maxChapter = $derived(Math.max(1, ...stats.byChapter.map((c) => c.pages)));
  const maxCharacter = $derived(Math.max(1, ...stats.topCharacters.map((c) => c.pages)));
  const plural = (n: number) => (n === 1 ? tr('page') : tr('pages'));
</script>

<section class="overview" aria-label={tr('Project stats')}>
  <div class="card progress">
    <h3>{tr('Progress')}</h3>
    <p class="hero">
      <strong>{Math.round(stats.progress * 100)}%</strong>
      <span>{tr('{0} of {1} {2} done', stats.byStatus.done, stats.pages, plural(stats.pages))}</span>
    </p>
    <div class="stack" role="img" aria-label={tr('Pages per status')}>
      {#each PAGE_STATUSES as status (status)}
        {#if stats.byStatus[status] > 0}
          <span
            class="segment"
            style:flex-grow={stats.byStatus[status]}
            style:background="var(--color-status-{status})"
            use:tooltip={{
              text: `${tx(`${STATUS_LABELS[status]}||status`)}: ${stats.byStatus[status]} ${plural(stats.byStatus[status])}`,
            }}
          ></span>
        {/if}
      {/each}
    </div>
    <ul class="legend">
      {#each PAGE_STATUSES as status (status)}
        <li>
          <span class="swatch" style:background="var(--color-status-{status})"></span>
          {tx(`${STATUS_LABELS[status]}||status`)}
          <span class="value">{stats.byStatus[status]}</span>
        </li>
      {/each}
    </ul>
  </div>

  <div class="card">
    <h3>{tr('Pages per chapter')}</h3>
    <table>
      <tbody>
        {#each stats.byChapter as chapter (chapter.chapterId)}
          <tr>
            <th scope="row">{chapter.title || tr('Untitled chapter')}</th>
            <td class="bar-cell">
              <span
                class="bar"
                style:width="{(chapter.pages / maxChapter) * 100}%"
                style:background={chapter.color}
                use:tooltip={{ text: `${chapter.title}: ${chapter.pages} ${plural(chapter.pages)}` }}
              ></span>
            </td>
            <td class="value">{chapter.pages}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  <div class="card">
    <h3>{tr('Most used characters')}</h3>
    {#if stats.topCharacters.length}
      <table>
        <tbody>
          {#each stats.topCharacters as character (character.tag)}
            <tr>
              <th scope="row">{character.tag}</th>
              <td class="bar-cell">
                <span
                  class="bar"
                  style:width="{(character.pages / maxCharacter) * 100}%"
                  style:background="var(--color-tag-characters)"
                  use:tooltip={{ text: `${character.tag}: ${character.pages} ${plural(character.pages)}` }}
                ></span>
              </td>
              <td class="value">{character.pages}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {:else}
      <p class="empty">{tr('Tag characters on pages to see who appears most.')}</p>
    {/if}
  </div>
</section>

<style>
  .overview {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: var(--space-5);
    padding: var(--space-6) var(--space-8) 0;
  }
  .card {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: var(--space-5) var(--space-6);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-surface);
  }
  h3 {
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
    color: var(--color-text-muted);
  }
  .hero {
    display: flex;
    align-items: baseline;
    gap: var(--space-4);
    margin: 0;
  }
  .hero strong {
    font-size: var(--text-2xl);
    font-weight: var(--weight-bold);
    font-variant-numeric: tabular-nums;
  }
  .hero span {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .stack {
    display: flex;
    gap: 2px;
    height: 10px;
  }
  .segment {
    min-width: 4px;
    flex-basis: 0;
  }
  .segment:first-child {
    border-radius: 4px 0 0 4px;
  }
  .segment:last-child {
    border-radius: 0 4px 4px 0;
  }
  .segment:only-child {
    border-radius: 4px;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-5);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  .legend li {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
  .swatch {
    width: 8px;
    height: 8px;
    border-radius: 2px;
  }
  .value {
    font-variant-numeric: tabular-nums;
    color: var(--color-text);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--text-sm);
  }
  th {
    max-width: 110px;
    padding: var(--space-1) var(--space-4) var(--space-1) 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: var(--weight-regular);
    text-align: left;
    color: var(--color-text-muted);
  }
  .bar-cell {
    width: 100%;
  }
  .bar {
    display: block;
    min-width: 4px;
    height: 8px;
    border-radius: 0 4px 4px 0;
  }
  td.value {
    padding-left: var(--space-4);
    text-align: right;
  }
  .empty {
    font-size: var(--text-sm);
    color: var(--color-text-subtle);
  }
</style>
