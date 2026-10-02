<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { ModelStatus, StoryView } from '../../shared/types.ts';
  import * as api from './lib/api.ts';
  import Prose from './components/Prose.svelte';
  import Dock from './components/Dock.svelte';
  import MoreSheet from './components/MoreSheet.svelte';

  let story = $state<StoryView | null>(null);
  let input = $state('');
  let streaming = $state('');
  let generating = $state(false);
  let error = $state('');
  let retryInput = $state<string | null>(null);
  let showMore = $state(false);
  let status = $state<ModelStatus | null>(null);
  let scroller: HTMLElement;

  onMount(async () => {
    try {
      story = await api.getStory();
      await tick();
      scroller.scrollTop = scroller.scrollHeight;
    } catch {
      error = '连不上 Tavern 服务';
    }
  });

  function nearBottom() {
    return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  }

  async function follow() {
    if (!nearBottom()) return;
    await tick();
    scroller.scrollTop = scroller.scrollHeight;
  }

  async function write(text: string) {
    if (!story || generating) return;
    generating = true;
    streaming = '';
    error = '';
    retryInput = null;
    input = '';
    await follow();
    try {
      await api.writeBeat(text, (e) => {
        if (!story) return;
        if (e.type === 'user') story.beats.push(e.beat);
        else if (e.type === 'token') streaming += e.text;
        else if (e.type === 'done' && e.beat) story.beats.push(e.beat);
        else if (e.type === 'error') {
          error = e.message;
          retryInput = '';
        }
        follow();
      });
    } catch (err) {
      error = (err as Error).message;
      // The text never reached the server, so give it back.
      if (text && !story.beats.some((b) => b.author === 'user' && b.text === text.trim())) input = text;
      retryInput = text;
    } finally {
      generating = false;
      streaming = '';
    }
  }

  async function openMore() {
    showMore = true;
    status = null;
    status = await api.getStatus().catch(() => ({ ok: false }));
  }

  async function reset() {
    story = await api.resetStory();
    showMore = false;
  }
</script>

<main>
  <nav class="bar">
    <button aria-label="故事库" disabled>‹</button>
    <span class="title">{story?.title ?? ''}</span>
    <button aria-label="更多" onclick={openMore}>⋯</button>
  </nav>

  <div class="scroll" bind:this={scroller}>
    {#if story}
      <Prose chapter={story.chapter} beats={story.beats} {streaming} {generating} />
    {/if}
    {#if error}
      <p class="error">
        {error}
        {#if retryInput !== null}<button onclick={() => write(retryInput ?? '')}>重试</button>{/if}
      </p>
    {/if}
  </div>

  <Dock
    bind:value={input}
    {generating}
    empty={!story || story.beats.length === 0}
    onsubmit={() => write(input)}
    onstop={() => api.stopGeneration()}
  />
</main>

{#if showMore}
  <MoreSheet {status} onclose={() => (showMore = false)} onreset={reset} />
{/if}

<style>
  main {
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  .bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: calc(6px + env(safe-area-inset-top, 0px)) 10px 4px;
    color: var(--mute);
  }
  .bar button {
    width: 44px;
    height: 36px;
    font-size: 22px;
    line-height: 1;
  }
  .bar button:disabled {
    opacity: 0.35;
  }
  .title {
    font-size: 12px;
    letter-spacing: 0.1em;
  }
  .scroll {
    flex: 1;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior: contain;
  }
  .error {
    max-width: 34em;
    margin: 0 auto 24px;
    padding: 0 26px;
    font-size: 13px;
    color: var(--danger);
  }
  .error button {
    margin-left: 8px;
    text-decoration: underline;
  }
</style>
