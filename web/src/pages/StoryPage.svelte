<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import type { ModelStatus, StoryDetail } from '../../../shared/types.ts';
  import * as api from '../lib/api.ts';
  import { go } from '../lib/router.svelte.ts';
  import { autostart } from '../lib/storyDraft.svelte.ts';
  import Prose from '../components/Prose.svelte';
  import Dock from '../components/Dock.svelte';
  import MoreSheet from '../components/MoreSheet.svelte';

  let { id }: { id: number } = $props();

  let story = $state<StoryDetail | null>(null);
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
      story = await api.getStory(id);
    } catch {
      go('/', true);
      return;
    }
    await tick();
    restorePosition();
    // A story that was just created writes its opening straight away.
    if (autostart.storyId === id && story.beats.length === 0) {
      autostart.storyId = 0;
      write('');
    }
  });

  type Position = { beatId: number | null; para: number };

  function restorePosition() {
    const beat = story?.readBeatId ? scroller.querySelector(`[data-beat-id="${story.readBeatId}"]`) : null;
    const para = beat?.querySelectorAll('p')[story?.readPara ?? 0] ?? beat;
    if (!(para instanceof HTMLElement)) {
      scroller.scrollTop = scroller.scrollHeight;
      return;
    }
    const first = scroller.querySelector('[data-beat-id] p') === para;
    const offset = para.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    scroller.scrollTop = first ? 0 : scroller.scrollTop + offset - 24;
  }

  // Remember the first paragraph on screen; at the very end, remember "the end".
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  function currentPosition(): Position {
    if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40) return { beatId: null, para: 0 };
    const top = scroller.getBoundingClientRect().top + 24;
    for (const beat of scroller.querySelectorAll<HTMLElement>('[data-beat-id]')) {
      if (beat.getBoundingClientRect().bottom <= top) continue;
      const paras = [...beat.querySelectorAll('p')];
      const i = paras.findIndex((p) => p.getBoundingClientRect().bottom > top);
      return { beatId: Number(beat.dataset.beatId), para: Math.max(0, i) };
    }
    return { beatId: null, para: 0 };
  }
  let position: Position = { beatId: null, para: 0 };
  let measuring = false;
  function onScroll() {
    if (measuring) return;
    measuring = true;
    requestAnimationFrame(() => {
      measuring = false;
      position = currentPosition();
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        saveTimer = undefined;
        api.savePosition(id, position.beatId, position.para);
      }, 500);
    });
  }
  onDestroy(() => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      api.savePosition(id, position.beatId, position.para);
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
      await api.writeBeat(id, text, (e) => {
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

  async function clear() {
    await api.clearStory(id);
    story = await api.getStory(id);
    showMore = false;
  }
</script>

<main>
  <nav class="bar">
    <button aria-label="返回故事库" onclick={() => go('/')}>‹</button>
    <span class="title">{story?.title ?? ''}</span>
    <button aria-label="更多" onclick={openMore} disabled={!story}>⋯</button>
  </nav>

  <div class="scroll" bind:this={scroller} onscroll={onScroll}>
    {#if story}
      <Prose chapters={story.chapters} beats={story.beats} {streaming} {generating} />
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

{#if showMore && story}
  <MoreSheet {story} {status} onclose={() => (showMore = false)} onclear={clear} onsaved={(s) => (story = s)} />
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
  .title {
    font-size: 12px;
    letter-spacing: 0.1em;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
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
