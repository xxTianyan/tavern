<script lang="ts">
  import type { Beat, Chapter } from '../../../shared/types.ts';
  import { chineseNumber } from '../../../shared/numerals.ts';
  import { parseInput } from '../../../shared/input.ts';
  import { longpress } from '../lib/longpress.ts';
  import { autosize } from '../lib/autosize.ts';

  let {
    chapters,
    beats,
    streaming,
    generating,
    rewriteSeq = null,
    extendId = null,
    truncatedId = null,
    checkingId = null,
    revised = null,
    selectedId = null,
    editingId = null,
    onpress,
    onextend,
    onversion,
    onsave,
    oncancel,
  }: {
    chapters: Chapter[];
    beats: Beat[];
    streaming: string;
    generating: boolean;
    // While a beat is being rewritten, it and everything after it give way to the new text.
    rewriteSeq?: number | null;
    // The beat being continued: new text appears at its end.
    extendId?: number | null;
    // A beat that stopped because it ran out of length.
    truncatedId?: number | null;
    // 写完自检: the beat being checked, and the last one it corrected with what was wrong.
    checkingId?: number | null;
    revised?: { id: number; problems: string[] } | null;
    selectedId?: number | null;
    editingId?: number | null;
    onpress: (beat: Beat) => void;
    onextend: (beat: Beat) => void;
    onversion: (beat: Beat, step: number) => void;
    onsave: (beat: Beat, text: string) => void;
    oncancel: () => void;
  } = $props();

  const paragraphs = (text: string) => text.split(/\n+/).map((p) => p.trim()).filter(Boolean);

  const startsAt = $derived(new Map(chapters.map((c) => [c.firstSeq, c])));
  const shown = $derived(generating && rewriteSeq !== null ? beats.filter((b) => b.seq < rewriteSeq) : beats);
  const lastSeq = $derived(beats.length ? beats[beats.length - 1].seq : 0);
  // Chapters that have begun but have no text yet (e.g. a brand-new story).
  const pending = $derived(chapters.filter((c) => c.firstSeq > lastSeq));
  const live = $derived(paragraphs(streaming));
  // Two story beats in a row (the reader pressed 继续 without writing anything) get a small break
  // between them, so it shows where one ends and the next begins.
  const afterStory = (i: number) => i > 0 && shown[i - 1].author === 'ai';

  let draft = $state('');
  let showProblems = $state(false);
  $effect(() => {
    if (revised) showProblems = false;
  });
  $effect(() => {
    const beat = beats.find((b) => b.id === editingId);
    if (beat) draft = beat.text;
  });
</script>

{#snippet header(c: Chapter)}
  <header class="chapter">
    <p class="no">第 {chineseNumber(c.no)} 章</p>
    <h1>{c.name}</h1>
    <p class="scene">{c.scene}</p>
    <p class="orn" aria-hidden="true">· · ·</p>
  </header>
{/snippet}

<article class="prose">
  {#each shown as beat, i (beat.id)}
    {@const chapter = startsAt.get(beat.seq)}
    {#if chapter}{@render header(chapter)}{:else if beat.author === 'ai' && afterStory(i)}<hr class="gap" />{/if}
    {#if beat.id === editingId}
      <div class="editing" data-beat-id={beat.id}>
        <textarea id="beat-edit" bind:value={draft} use:autosize={draft} class:me={beat.author === 'user'}></textarea>
        <div class="edit-actions">
          <button onclick={oncancel}>取消</button>
          <button class="save" onclick={() => onsave(beat, draft)}>保存</button>
        </div>
      </div>
    {:else}
      <div
        class="beat"
        class:selected={beat.id === selectedId}
        data-beat-id={beat.id}
        use:longpress={() => !generating && onpress(beat)}
      >
        {#if beat.author === 'user'}
          <p class="me">
            {#each parseInput(beat.text) as part}
              {#if part.kind === 'direct'}<span class="direct">（{part.text}）</span>{:else}{part.text}{/if}
            {/each}
          </p>
        {:else if generating && beat.id === extendId}
          {@const all = paragraphs(beat.text + streaming)}
          {#each all as p, i}
            <p class="para">{p}{#if i === all.length - 1}<span class="caret"></span>{/if}</p>
          {/each}
        {:else}
          {#each paragraphs(beat.text) as p}
            <p class="para">{p}</p>
          {/each}
        {/if}
        {#if beat.id === checkingId}
          <p class="note">正在对照前文检查……</p>
        {:else if beat.id === revised?.id}
          <button class="note" onclick={() => (showProblems = !showProblems)}>
            已对照前文修正 {revised.problems.length} 处 · 原版在上一个版本{showProblems ? '' : ' · 看看改了什么'}
          </button>
          {#if showProblems}
            <ul class="problems">
              {#each revised.problems as p}<li>{p}</li>{/each}
            </ul>
          {/if}
        {/if}
        {#if beat.id === truncatedId && !generating}
          <button class="more" onclick={() => onextend(beat)}>这段好像没写完 · 接着写</button>
        {/if}
        {#if beat.versions > 1}
          <div class="versions">
            <button aria-label="上一个版本" disabled={generating || beat.version === 0} onclick={() => onversion(beat, -1)}>‹</button>
            <span>{beat.version + 1} / {beat.versions}</span>
            <button aria-label="下一个版本" disabled={generating || beat.version === beat.versions - 1} onclick={() => onversion(beat, 1)}>›</button>
          </div>
        {/if}
      </div>
    {/if}
  {/each}

  {#each pending as c (c.id)}{@render header(c)}{/each}

  {#if generating && extendId === null}
    {#if pending.length === 0 && afterStory(shown.length)}<hr class="gap" />{/if}
    {#each live as p, i}
      <p class="para">{p}{#if i === live.length - 1}<span class="caret"></span>{/if}</p>
    {:else}
      <p class="para"><span class="caret"></span></p>
    {/each}
  {/if}
</article>

<style>
  .prose {
    max-width: 34em;
    margin: 0 auto;
    padding: 0 26px 32px;
    font-family: var(--serif);
    font-size: var(--read-size);
    line-height: 2;
    letter-spacing: 0.02em;
  }
  .chapter {
    text-align: center;
    padding: 28px 0 22px;
  }
  .chapter p {
    margin: 0;
  }
  .no {
    font-size: 12px;
    letter-spacing: 0.3em;
    color: var(--mute);
  }
  h1 {
    margin: 6px 0 8px;
    font-size: 26px;
    font-weight: 600;
    letter-spacing: 0.1em;
    line-height: 1.4;
  }
  .scene {
    font-family: var(--sans);
    font-size: 12px;
    color: var(--mute);
  }
  .orn {
    margin-top: 14px !important;
    font-size: 11px;
    letter-spacing: 0.6em;
    color: var(--mute);
  }
  .beat {
    border-radius: 6px;
    margin: 0 -8px;
    padding: 0 8px;
    transition: background 0.2s;
    -webkit-touch-callout: none;
    -webkit-user-select: none;
    user-select: none;
  }
  .beat.selected {
    background: var(--highlight);
  }
  .gap {
    width: 2.5em;
    margin: 1.1em auto 1.3em;
    border: 0;
    border-top: 1px solid var(--line);
  }
  .para {
    margin: 0 0 0.6em;
    text-indent: 2em;
    text-align: justify;
  }
  .me {
    margin: 1em 0;
    padding-left: 12px;
    border-left: 2px solid var(--accent-line);
    color: var(--accent);
    font-size: 0.88em;
    line-height: 1.85;
  }
  .direct {
    color: var(--mute);
  }
  .more {
    display: block;
    margin: -0.2em 0 0.8em auto;
    font-family: var(--sans);
    font-size: 13px;
    color: var(--accent);
  }
  .note {
    display: block;
    margin: -0.2em 0 0.6em;
    font-family: var(--sans);
    font-size: 12px;
    line-height: 1.6;
    color: var(--mute);
    text-align: left;
  }
  .problems {
    margin: -0.2em 0 0.8em;
    padding-left: 1.2em;
    font-family: var(--sans);
    font-size: 12px;
    line-height: 1.7;
    color: var(--mute);
  }
  .versions {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 4px;
    margin: -0.3em 0 0.6em;
    font-family: var(--sans);
    font-size: 12px;
    color: var(--mute);
    letter-spacing: 0.1em;
  }
  .versions button {
    width: 32px;
    height: 28px;
    font-size: 18px;
    color: var(--accent);
  }
  .versions button:disabled {
    color: var(--line);
  }
  .editing {
    margin: 0.4em -8px 0.8em;
    padding: 8px;
    border-radius: 8px;
    background: var(--highlight);
  }
  .editing textarea {
    width: 100%;
    border: 0;
    outline: none;
    resize: none;
    background: transparent;
    color: var(--ink);
    font: inherit;
    line-height: 2;
  }
  .editing textarea.me {
    color: var(--accent);
  }
  .edit-actions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    font-family: var(--sans);
  }
  .edit-actions button {
    padding: 6px 16px;
    border-radius: 16px;
    font-size: 14px;
    border: 1px solid var(--line);
  }
  .edit-actions .save {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
  }
  .caret {
    display: inline-block;
    width: 0.45em;
    height: 1em;
    margin-left: 2px;
    vertical-align: -0.12em;
    background: var(--accent);
    animation: blink 1s steps(2) infinite;
  }
  @keyframes blink {
    50% {
      opacity: 0;
    }
  }
</style>
