<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { CharacterCandidate, CharacterKind } from '../../../shared/types.ts';
  import { emptyFields } from '../../../shared/stcard.ts';
  import * as api from '../lib/api.ts';
  import { go } from '../lib/router.svelte.ts';
  import { draft } from '../lib/draft.svelte.ts';

  let { kind }: { kind: CharacterKind } = $props();

  const BATCH = 3;
  let idea = $state('');
  let candidates = $state<CharacterCandidate[]>([]);
  let pending = $state(0);
  let open = $state<number | null>(null);
  let error = $state('');
  let alive = true;
  onDestroy(() => (alive = false));

  async function generate(fresh: boolean) {
    if (!idea.trim()) {
      error = '先写一句描述';
      return;
    }
    error = '';
    if (fresh) {
      candidates = [];
      open = null;
    }
    pending = BATCH;
    for (let i = 0; i < BATCH && alive; i++) {
      try {
        const avoid = candidates.map((c) => `${c.name}：${c.summary}`);
        const c = await api.brainstorm(idea, kind, avoid);
        if (!alive) return;
        candidates.push(c);
      } catch (err) {
        error = (err as Error).message;
        break;
      } finally {
        pending--;
      }
    }
    pending = 0;
  }

  function back() {
    const to = draft.returnTo;
    draft.returnTo = null;
    go(to ?? (kind === 'persona' ? '/characters/persona' : '/characters'));
  }

  function choose(c: CharacterCandidate) {
    draft.value = {
      ...emptyFields(),
      name: c.name,
      age: `${c.age}岁`,
      summary: c.summary,
      appearance: c.appearance,
      personality: c.personality,
      speech: c.speech,
      background: c.background,
      kind,
      adult: c.age >= 18,
      source: 'generated',
    };
    go(`/characters/new/${kind}`);
  }
</script>

<main>
  <nav class="bar">
    <button aria-label="返回" onclick={back}>‹</button>
    <span>一句话生成{kind === 'persona' ? '身份' : '角色'}</span>
    <span class="spacer"></span>
  </nav>

  <div class="scroll">
    <form class="ask" onsubmit={(e) => (e.preventDefault(), generate(true))}>
      <textarea
        id="gen-idea"
        bind:value={idea}
        rows="2"
        placeholder={kind === 'persona' ? '刚到长安赴任的年轻评事，心思细密' : '三十岁的落魄画家，嘴硬心软'}
        oninput={() => (error = '')}
      ></textarea>
      <button class="go" type="submit" disabled={pending > 0}>{pending > 0 ? '构思中……' : '生成候选'}</button>
    </form>
    {#if error}<p class="error">{error}</p>{/if}

    <ul class="list">
      {#each candidates as c, i}
        <li class="cand">
          <button class="summary" onclick={() => (open = open === i ? null : i)} aria-expanded={open === i}>
            <span class="name">{c.name}<small>{c.gender} · {c.age}岁</small></span>
            <span class="line">{c.summary}</span>
          </button>
          {#if open === i}
            <dl>
              <dt>外貌</dt><dd>{c.appearance}</dd>
              <dt>性格</dt><dd>{c.personality}</dd>
              <dt>说话方式</dt><dd>{c.speech}</dd>
              <dt>背景</dt><dd>{c.background}</dd>
            </dl>
          {/if}
          <div class="actions">
            <button class="more" onclick={() => (open = open === i ? null : i)}>{open === i ? '收起' : '看详情'}</button>
            <button class="pick" onclick={() => choose(c)}>选这个</button>
          </div>
        </li>
      {/each}
      {#each { length: pending } as _}
        <li class="cand ghost" aria-label="正在构思"><span></span><span></span></li>
      {/each}
    </ul>

    {#if candidates.length > 0 && pending === 0}
      <button class="again" onclick={() => generate(false)}>再来 {BATCH} 个</button>
    {/if}
  </div>
</main>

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
    font-size: 15px;
  }
  .bar button,
  .spacer {
    width: 44px;
    height: 36px;
    font-size: 22px;
    color: var(--mute);
  }
  .scroll {
    flex: 1;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    padding: 12px 20px calc(40px + env(safe-area-inset-bottom, 0px));
    max-width: 600px;
    width: 100%;
    margin: 0 auto;
    display: grid;
    gap: 16px;
    align-content: start;
  }
  .ask {
    display: grid;
    gap: 10px;
  }
  textarea {
    width: 100%;
    font: 16px/1.6 var(--sans);
    color: var(--ink);
    background: var(--field);
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 10px 12px;
    outline: none;
    resize: none;
  }
  textarea:focus {
    border-color: var(--accent-line);
  }
  ::placeholder {
    color: var(--mute);
  }
  .go {
    padding: 12px;
    border-radius: 24px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 15px;
  }
  .go:disabled {
    opacity: 0.6;
  }
  .error {
    margin: 0;
    font-size: 13px;
    color: var(--danger);
  }
  .list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 12px;
  }
  .cand {
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--sheet);
    padding: 14px 16px;
    display: grid;
    gap: 10px;
    animation: appear 0.3s ease-out;
  }
  .summary {
    display: grid;
    gap: 4px;
    text-align: left;
  }
  .name {
    font-family: var(--serif);
    font-size: 18px;
    font-weight: 600;
  }
  .name small {
    margin-left: 8px;
    font-family: var(--sans);
    font-size: 12px;
    font-weight: 400;
    color: var(--mute);
  }
  .line {
    font-family: var(--serif);
    font-size: 14px;
    line-height: 1.7;
  }
  dl {
    margin: 0;
    display: grid;
    grid-template-columns: 4.5em 1fr;
    gap: 8px 8px;
    font-size: 14px;
    line-height: 1.7;
  }
  dt {
    color: var(--mute);
    font-size: 13px;
  }
  dd {
    margin: 0;
    font-family: var(--serif);
  }
  .actions {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .more {
    font-size: 13px;
    color: var(--mute);
  }
  .pick {
    padding: 7px 18px;
    border-radius: 18px;
    border: 1px solid var(--accent);
    color: var(--accent);
    font-size: 14px;
  }
  .ghost {
    height: 96px;
    align-content: center;
  }
  .ghost span {
    display: block;
    height: 12px;
    border-radius: 6px;
    background: var(--highlight);
    animation: pulse 1.2s ease-in-out infinite;
  }
  .ghost span:first-child {
    width: 40%;
    height: 16px;
  }
  .again {
    justify-self: center;
    padding: 9px 22px;
    border-radius: 20px;
    border: 1px dashed var(--accent-line);
    color: var(--accent);
    font-size: 14px;
  }
  @keyframes pulse {
    50% {
      opacity: 0.4;
    }
  }
  @keyframes appear {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
  }
</style>
