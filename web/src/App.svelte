<script lang="ts">
  import { onMount } from 'svelte';
  import * as api from './lib/api.ts';
  import { go, router } from './lib/router.svelte.ts';
  import Library from './pages/Library.svelte';
  import StoryPage from './pages/StoryPage.svelte';
  import NewStory from './pages/NewStory.svelte';
  import Characters from './pages/Characters.svelte';
  import CharacterEditor from './pages/CharacterEditor.svelte';
  import CharacterGenerate from './pages/CharacterGenerate.svelte';
  import Placeholder from './pages/Placeholder.svelte';

  // Opening the app with no address goes straight back to the last story.
  let ready = $state(router.hasHash);
  onMount(async () => {
    if (ready) return;
    try {
      const { lastStoryId } = await api.getApp();
      if (lastStoryId) {
        history.replaceState(null, '', '#/');
        go(`/story/${lastStoryId}`);
      }
    } catch {
      // Fall through to the library, which shows the connection error.
    }
    ready = true;
  });

  const r = $derived(router.route);
</script>

{#if ready}
  {#if r.name === 'story'}
    {#key r.id}<StoryPage id={r.id} />{/key}
  {:else if r.name === 'new'}
    <NewStory />
  {:else if r.name === 'characters'}
    <Characters kind={r.kind} />
  {:else if r.name === 'character'}
    {#key r.id}<CharacterEditor id={r.id} />{/key}
  {:else if r.name === 'characterNew'}
    <CharacterEditor kind={r.kind} />
  {:else if r.name === 'characterGenerate'}
    <CharacterGenerate kind={r.kind} />
  {:else if r.name === 'settings'}
    <Placeholder />
  {:else}
    <Library />
  {/if}
{/if}
