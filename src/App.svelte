<script lang="ts">
  import { ProjectRepository, getDatabase } from '@services/storage';
  import { Toaster } from '@ui/components';
  import LiveRegion from '@ui/a11y/LiveRegion.svelte';
  import AboutDialog from '@ui/about/AboutDialog.svelte';
  import AppSettingsDialog from '@ui/settings/AppSettingsDialog.svelte';
  import Gallery from '@ui/dev/Gallery.svelte';
  import EditorRoute from '@ui/editor/EditorRoute.svelte';
  import HomeScreen from '@ui/home/HomeScreen.svelte';
  import ErrorBoundary from '@ui/errors/ErrorBoundary.svelte';
  import { installErrorMessages } from '@ui/errors/global';
  import { router } from '@ui/router.svelte';
  import { handleLaunchFiles, registerServiceWorker } from '@ui/pwa';
  import { installAppApi } from '@ui/api/appApi';
  import AgentDialog from '@ui/agent/AgentDialog.svelte';
  import { agentLink } from '@ui/agent/agentLink.svelte';
  import { assistantLink } from '@ui/assistant/assistantLink.svelte';

  const showGallery = new URLSearchParams(location.search).has('gallery');
  const repo = new ProjectRepository(getDatabase());
  const route = $derived(router.route);

  if (!showGallery) {
    installErrorMessages();
    registerServiceWorker();
    handleLaunchFiles(repo);
    installAppApi(repo);
    agentLink.install(repo);
    assistantLink.install(repo);
  }
</script>

{#if showGallery}
  <Gallery />
{:else if route.name === 'project'}
  {#key route.id}
    <EditorRoute id={route.id} {repo} />
  {/key}
{:else}
  <ErrorBoundary
    area="home"
    actions={[{ label: 'Reload the app', run: () => location.reload(), keep: true }]}
  >
    <HomeScreen {repo} />
  </ErrorBoundary>
{/if}
{#if !showGallery}
  <AppSettingsDialog />
  <AboutDialog />
  <AgentDialog />
  <Toaster />
{/if}
<LiveRegion />
