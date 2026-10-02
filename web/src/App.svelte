<script lang="ts">
  import { onMount } from 'svelte';
  import * as api from './lib/api.ts';
  import { go, router } from './lib/router.svelte.ts';
  import Library from './pages/Library.svelte';
  import StoryPage from './pages/StoryPage.svelte';
  import NewStory from './pages/NewStory.svelte';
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
</script>

{#if ready}
  {#if router.route.name === 'story'}
    {#key router.route.id}<StoryPage id={router.route.id} />{/key}
  {:else if router.route.name === 'new'}
    <NewStory />
  {:else if router.route.name === 'characters' || router.route.name === 'settings'}
    <Placeholder tab={router.route.name} />
  {:else}
    <Library />
  {/if}
{/if}
