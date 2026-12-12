<script lang="ts">
  import { announcer } from './announce.svelte';
</script>

<!-- Two regions taking turns: changing which one has text makes readers repeat equal messages. -->
<div class="visually-hidden" role="status" aria-live="polite" data-testid="announcer">
  <span>{announcer.count % 2 === 0 ? announcer.message : ''}</span>
  <span>{announcer.count % 2 === 1 ? announcer.message : ''}</span>
</div>
