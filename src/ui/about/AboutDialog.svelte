<script lang="ts">
  import { APP_LICENSE, APP_VERSION } from '@core/version';
  import { tr, tx } from '@ui/i18n';
  import { Modal } from '../components';
  import { about, PROJECT_URL } from './about.svelte';

  const links = [
    { label: 'User guide', href: `${PROJECT_URL}/blob/main/docs/user-guide.md` },
    { label: 'Source code', href: PROJECT_URL },
    // Written by the build, with the licenses of the libraries and fonts in it.
    ...(import.meta.env.PROD
      ? [{ label: 'Licenses of the parts it uses', href: `${import.meta.env.BASE_URL}licenses.txt` }]
      : []),
  ];
</script>

<Modal bind:open={about.open} title={tr('About')} width="420px">
  <h3>{tr('Comic Book Panel Manager')}</h3>
  <p class="version" data-testid="app-version">{tr('Version {0}', APP_VERSION)}</p>
  <p>{tr('Plan, lay out and letter comic pages. Your comics stay in this browser, on this computer.')}</p>
  <p>
    {tr(
      'Free software under the {0} license: you can use, study, share and improve it. It comes without any warranty.',
      APP_LICENSE.replace('-only', ''),
    )}
  </p>
  <ul>
    {#each links as link (link.href)}
      <li><a href={link.href} target="_blank" rel="noreferrer">{tx(link.label)}</a></li>
    {/each}
  </ul>
</Modal>

<style>
  h3 {
    margin: 0;
    font-size: var(--text-lg);
  }
  p {
    margin: 0 0 var(--space-5);
    line-height: 1.5;
  }
  .version {
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }
  ul {
    display: grid;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  a {
    color: var(--color-accent);
  }
</style>
