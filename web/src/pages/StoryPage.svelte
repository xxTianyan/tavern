<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import type { Beat, GenEvent, ModelStatus, StoryDetail } from '../../../shared/types.ts';
  import * as api from '../lib/api.ts';
  import { Pacer } from '../lib/pace.ts';
  import { go } from '../lib/router.svelte.ts';
  import { autostart, pendingAction } from '../lib/storyDraft.svelte.ts';
  import { pageBusy } from '../lib/update.ts';
  import Prose from '../components/Prose.svelte';
  import BeatSheet, { type BeatAction, type BeatMode } from '../components/BeatSheet.svelte';
  import Dock from '../components/Dock.svelte';
  import MoreSheet from '../components/MoreSheet.svelte';

  let { id }: { id: number } = $props();

  let story = $state<StoryDetail | null>(null);
  // What the reader is typing survives leaving the page (iOS may reload a backgrounded app).
  const inputKey = `input:${id}`;
  let input = $state(readInput());
  function readInput(): string {
    try {
      return localStorage.getItem(inputKey) ?? '';
    } catch {
      return '';
    }
  }
  $effect(() => {
    try {
      if (input) localStorage.setItem(inputKey, input);
      else localStorage.removeItem(inputKey);
    } catch {
      // Private mode: just not remembered.
    }
  });
  let streaming = $state('');
  let generating = $state(false);
  let error = $state('');
  let retry = $state<(() => void) | null>(null);
  let showMore = $state(false);
  let selected = $state<Beat | null>(null);
  let editingId = $state<number | null>(null);
  let rewriteSeq = $state<number | null>(null);
  let extendId = $state<number | null>(null);
  let truncatedId = $state<number | null>(null);
  // 写完自检: the beat being checked against the story so far, and the last one it corrected.
  let checkingId = $state<number | null>(null);
  let revised = $state<{ id: number; problems: string[] } | null>(null);
  let status = $state<ModelStatus | null>(null);
  let scroller: HTMLElement;
  // The stream being shown at reading pace; stopping shows the rest at once.
  let pacer: Pacer<GenEvent> | null = null;

  $effect(() => {
    pageBusy.value = generating || editingId !== null;
  });
  onDestroy(() => (pageBusy.value = false));

  // The server keeps writing when the connection drops (on iPhone, usually from switching apps).
  // Waits for it to finish and loads what it saved. Throws if the server cannot be reached.
  async function catchUp() {
    while ((await api.getGeneration()).storyId === id) await new Promise((r) => setTimeout(r, 1500));
    const end = nearBottom();
    story = await api.getStory(id);
    truncatedId = null;
    await tick();
    if (end) scroller.scrollTop = scroller.scrollHeight;
    watchMemory();
  }

  // A failed stream: a dropped connection is caught up with; anything else is shown.
  async function recover(err: unknown, again: () => void) {
    if (err instanceof TypeError) {
      try {
        await catchUp();
        return;
      } catch {
        error = '连不上服务器，请检查网络';
        retry = again;
        return;
      }
    }
    error = (err as Error).message;
    retry = again;
  }

  onMount(async () => {
    try {
      story = await api.getStory(id);
    } catch {
      go('/', true);
      return;
    }
    await tick();
    restorePosition();
    // Reopened while a beat is still being written (e.g. iOS reloaded the page): wait for it.
    if ((await api.getGeneration().catch(() => null))?.storyId === id) {
      generating = true;
      try {
        await catchUp();
      } catch {
        // Shown as not writing; the reader can try again.
      } finally {
        generating = false;
      }
      return;
    }
    // A story that was just created writes its opening straight away.
    if (autostart.storyId === id && story.beats.length === 0) {
      autostart.storyId = 0;
      write('');
    }
    // A beat action saved as a new story continues here.
    if (pendingAction.storyId === id) {
      const beat = story.beats.find((b) => b.id === pendingAction.beatId);
      const action = pendingAction.action;
      pendingAction.storyId = 0;
      if (beat && action === 'regenerate') regenerate(beat);
      if (beat && action === 'edit') editingId = beat.id;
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
    truncatedId = null;
    revised = null;
    error = '';
    retry = null;
    input = '';
    await follow();
    try {
      pacer = new Pacer<GenEvent>((e) => {
        if (!story) return;
        if (e.type === 'user') story.beats.push(e.beat);
        else if (e.type === 'token') streaming += e.text;
        else if (e.type === 'done' && e.beat) {
          story.beats.push(e.beat);
          truncatedId = e.truncated ? e.beat.id : null;
        } else if (e.type === 'checking') checkingId = story.beats[story.beats.length - 1]?.id ?? null;
        else if (e.type === 'checked') checked(e.beat, e.problems);
        else if (e.type === 'error') {
          error = e.message;
          retry = () => write('');
        }
        follow();
      });
      await api.writeBeat(id, text, pacer.push);
      await pacer.drain();
      watchMemory();
    } catch (err) {
      pacer?.flush();
      await recover(err, () => write(text));
      // The text never reached the server, so give it back.
      if (text && story && !story.beats.some((b) => b.author === 'user' && b.text === text.trim())) input = text;
    } finally {
      pacer = null;
      generating = false;
      checkingId = null;
      streaming = '';
    }
  }

  // 替我写: the suggestion streams into the input box, replacing a hint typed there. The reader
  // edits it and sends it as usual.
  let ghostwriting = $state(false);
  async function impersonate() {
    if (!story || generating) return;
    const hint = input.trim();
    generating = true;
    ghostwriting = true;
    error = '';
    retry = null;
    input = '';
    try {
      await api.impersonate(id, hint, (e) => {
        if (e.type === 'token') input += e.text;
        else if (e.type === 'done') input = e.text || hint;
        else if (e.type === 'error') {
          error = e.message;
          retry = () => impersonate();
          input ||= hint;
        }
      });
    } catch (err) {
      error = err instanceof TypeError ? '连不上服务器，请检查网络' : (err as Error).message;
      input ||= hint;
    } finally {
      generating = false;
      ghostwriting = false;
    }
  }

  // The check is over: a corrected beat replaces the draft (which stays as its previous version).
  function checked(beat: Beat | null, problems: string[]) {
    checkingId = null;
    if (!beat) return;
    replaceBeat(beat);
    revised = { id: beat.id, problems };
  }

  function replaceBeat(beat: Beat) {
    if (!story) return;
    story.beats = story.beats.map((b) => (b.id === beat.id ? beat : b));
  }

  // Drops everything after `seq`, as the server just did.
  function cutAfter(seq: number) {
    if (!story) return;
    story.beats = story.beats.filter((b) => b.seq <= seq);
    story.chapters = story.chapters.filter((c) => c.no === 1 || c.firstSeq <= seq);
  }

  async function regenerate(beat: Beat) {
    if (!story || generating) return;
    generating = true;
    rewriteSeq = beat.seq;
    streaming = '';
    truncatedId = null;
    revised = null;
    error = '';
    retry = null;
    try {
      pacer = new Pacer<GenEvent>((e) => {
        if (e.type === 'token') streaming += e.text;
        else if (e.type === 'done' && e.beat) {
          cutAfter(e.removedAfter ?? beat.seq);
          replaceBeat(e.beat);
          truncatedId = e.truncated ? e.beat.id : null;
        } else if (e.type === 'checking') checkingId = beat.id;
        else if (e.type === 'checked') checked(e.beat, e.problems);
        else if (e.type === 'error') {
          error = e.message;
          retry = () => regenerate(beat);
        }
      });
      await api.regenerateBeat(id, beat.id, pacer.push);
      await pacer.drain();
      watchMemory();
    } catch (err) {
      pacer?.flush();
      await recover(err, () => regenerate(beat));
    } finally {
      pacer = null;
      generating = false;
      checkingId = null;
      rewriteSeq = null;
      streaming = '';
    }
  }

  // Writes more at the end of the last beat.
  async function extend(beat: Beat) {
    if (!story || generating) return;
    generating = true;
    extendId = beat.id;
    truncatedId = null;
    revised = null;
    streaming = '';
    error = '';
    retry = null;
    await follow();
    try {
      pacer = new Pacer<GenEvent>((e) => {
        if (e.type === 'token') streaming += e.text;
        else if (e.type === 'done' && e.beat) {
          replaceBeat(e.beat);
          truncatedId = e.truncated ? e.beat.id : null;
        } else if (e.type === 'error') {
          error = e.message;
          retry = () => extend(beat);
        }
        follow();
      });
      await api.continueBeat(id, beat.id, pacer.push);
      await pacer.drain();
      watchMemory();
    } catch (err) {
      pacer?.flush();
      await recover(err, () => extend(beat));
    } finally {
      pacer = null;
      generating = false;
      extendId = null;
      streaming = '';
    }
  }

  // After a beat, the server tidies up memory in the background and may start a new chapter.
  // Check back a few times so a new chapter title appears without reloading.
  let memoryTimer: ReturnType<typeof setTimeout> | undefined;
  function watchMemory(tries = 6) {
    clearTimeout(memoryTimer);
    memoryTimer = setTimeout(async () => {
      try {
        const { memory, chapters } = await api.getMemory(id);
        if (story && !generating) story.chapters = chapters;
        if (memory.pending && tries > 1) watchMemory(tries - 1);
      } catch {
        // Not important enough to bother the reader.
      }
    }, 4000);
  }
  onDestroy(() => clearTimeout(memoryTimer));

  async function act(fn: () => Promise<void>) {
    error = '';
    try {
      await fn();
    } catch (err) {
      error = (err as Error).message;
    }
  }

  function choose(action: BeatAction, mode: BeatMode) {
    const beat = selected;
    selected = null;
    if (!beat) return;
    if (action === 'extend') {
      extend(beat);
      return;
    }
    if (mode === 'current') {
      if (action === 'regenerate') regenerate(beat);
      else if (action === 'edit') editingId = beat.id;
      else if (action === 'delete') act(async () => {
        await api.deleteAfter(id, beat.id);
        cutAfter(beat.seq);
        watchMemory();
      });
      return;
    }
    act(async () => {
      const branch = await api.branchAt(id, beat.id);
      if (action === 'regenerate' || action === 'edit') {
        Object.assign(pendingAction, { storyId: branch.id, beatId: branch.beatId, action });
      }
      go(`/story/${branch.id}`);
    });
  }

  function saveEdit(beat: Beat, text: string) {
    act(async () => {
      if (text.trim() && text.trim() !== beat.text) {
        replaceBeat(await api.editBeat(id, beat.id, text));
        watchMemory();
      }
      editingId = null;
    });
  }

  function switchVersion(beat: Beat, step: number) {
    act(async () => {
      replaceBeat(await api.showVersion(id, beat.id, beat.version + step));
      watchMemory();
    });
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
    <span class="title">{story ? (story.branchCount > 1 ? `${story.title} · ${story.branchName}` : story.title) : ''}</span>
    <button aria-label="更多" onclick={openMore} disabled={!story}>⋯</button>
  </nav>

  <div class="scroll" bind:this={scroller} onscroll={onScroll}>
    {#if story}
      <Prose
        chapters={story.chapters}
        beats={story.beats}
        {streaming}
        generating={generating && !ghostwriting}
        {rewriteSeq}
        {extendId}
        {truncatedId}
        {checkingId}
        {revised}
        selectedId={selected?.id ?? null}
        {editingId}
        onpress={(b) => ((selected = b), (editingId = null))}
        onversion={switchVersion}
        onextend={extend}
        onsave={saveEdit}
        oncancel={() => (editingId = null)}
      />
    {/if}
    {#if error}
      <p class="error">
        {error}
        {#if retry}<button onclick={() => retry?.()}>重试</button>{/if}
      </p>
    {/if}
  </div>

  <Dock
    bind:value={input}
    {generating}
    empty={!story || story.beats.length === 0}
    onsubmit={() => write(input)}
    onstop={() => {
      api.stopGeneration();
      pacer?.flush();
    }}
    onimpersonate={impersonate}
  />
</main>

{#if selected && story}
  {@const beat = selected}
  <BeatSheet
    {beat}
    later={story.beats.filter((b) => b.seq > beat.seq).length}
    onclose={() => (selected = null)}
    onchoose={choose}
  />
{/if}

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
