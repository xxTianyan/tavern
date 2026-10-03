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
  import Settings from './pages/Settings.svelte';
  import Styles from './pages/Styles.svelte';
  import StyleEditor from './pages/StyleEditor.svelte';
  import Login from './pages/Login.svelte';
  import { auth } from './lib/auth.svelte.ts';

  // Opening the app with no address goes straight back to the last story.
  let ready = $state(false);
  onMount(async () => {
    try {
      auth.state = (await api.getAuth()).state;
    } catch {
      // Unreachable server: let the pages show the connection error.
      auth.state = 'ok';
    }
    if (auth.state !== 'ok' || router.hasHash) {
      ready = true;
      return;
    }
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

{#if auth.state === 'login' || auth.state === 'setup'}
  <Login mode={auth.state} />
{:else if ready}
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
  {:else if r.name === 'styles'}
    <Styles />
  {:else if r.name === 'style'}
    {#key r.id}<StyleEditor id={r.id} />{/key}
  {:else if r.name === 'styleNew'}
    <StyleEditor ai={r.ai} />
  {:else if r.name === 'settings'}
    <Settings />
  {:else}
    <Library />
  {/if}
{/if}
