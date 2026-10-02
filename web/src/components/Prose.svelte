<script lang="ts">
  import type { Beat, Chapter } from '../../../shared/types.ts';
  import { chineseNumber } from '../../../shared/numerals.ts';

  let { chapters, beats, streaming, generating }: {
    chapters: Chapter[];
    beats: Beat[];
    streaming: string;
    generating: boolean;
  } = $props();

  const paragraphs = (text: string) => text.split(/\n+/).map((p) => p.trim()).filter(Boolean);

  const startsAt = $derived(new Map(chapters.map((c) => [c.firstSeq, c])));
  const lastSeq = $derived(beats.length ? beats[beats.length - 1].seq : 0);
  // Chapters that have begun but have no text yet (e.g. a brand-new story).
  const pending = $derived(chapters.filter((c) => c.firstSeq > lastSeq));
  const live = $derived(paragraphs(streaming));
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
  {#each beats as beat (beat.id)}
    {@const chapter = startsAt.get(beat.seq)}
    {#if chapter}{@render header(chapter)}{/if}
    <div class="beat" data-beat-id={beat.id}>
      {#if beat.author === 'user'}
        <p class="me">{beat.text}</p>
      {:else}
        {#each paragraphs(beat.text) as p}
          <p class="para">{p}</p>
        {/each}
      {/if}
    </div>
  {/each}

  {#each pending as c (c.id)}{@render header(c)}{/each}

  {#if generating}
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
