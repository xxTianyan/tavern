<script lang="ts">
  import { onMount } from 'svelte';
  import type { Style } from '../../../shared/types.ts';
  import * as api from '../lib/api.ts';
  import { go } from '../lib/router.svelte.ts';
  import { longpress } from '../lib/longpress.ts';
  import { firstLines } from '../lib/styleText.ts';
  import Sheet from '../components/Sheet.svelte';
  import TabBar from '../components/TabBar.svelte';

  let all = $state<Style[] | null>(null);
  let adding = $state(false);
  let picked = $state<Style | null>(null);
  let confirmDelete = $state(false);
  let error = $state('');

  async function load() {
    try {
      all = await api.listStyles();
    } catch {
      error = '连不上服务器，请确认电脑上的服务已经启动';
    }
  }
  onMount(load);

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      picked = null;
      await load();
    } catch (err) {
      error = (err as Error).message;
      picked = null;
    }
  }
</script>

<main>
  <div class="scroll">
    <header>
      <div class="title">
        <h1>文风</h1>
        <button class="plus" aria-label="添加文风" onclick={() => (adding = true)}>＋</button>
      </div>
      <p class="lead">故事用什么笔调来写。AI 主要照着每个文风里的范文写。</p>
    </header>

    {#if error}<p class="error">{error}</p>{/if}

    {#if all}
      <ul class="list">
        {#each all as s (s.id)}
          <li>
            <a class="item" href="#/styles/{s.id}" use:longpress={() => ((picked = s), (confirmDelete = false))}>
              <span class="n">{s.name}{#if s.builtin}<small>内置</small>{/if}</span>
              <span class="t">{s.tone}</span>
              <span class="s">{firstLines(s.sample)}</span>
            </a>
          </li>
        {:else}
          <li class="empty">还没有文风。点右上角的 ＋ 粘贴一段范文，或者让 AI 写一个。</li>
        {/each}
      </ul>
    {/if}
  </div>
  <TabBar active="styles" />
</main>

{#if adding}
  <Sheet label="添加文风" onclose={() => (adding = false)}>
    <div class="head"><h2>添加文风</h2></div>
    <button class="row" onclick={() => go('/styles/new/ai')}><span>让 AI 写</span><em>一句话描述，AI 写出要求和范文</em></button>
    <button class="row" onclick={() => go('/styles/new')}><span>粘贴范文</span><em>用一段自己喜欢的文字</em></button>
  </Sheet>
{/if}

{#if picked}
  {@const s = picked}
  <Sheet label="文风操作" onclose={() => (picked = null)}>
    <div class="head"><h2>{s.name}</h2><p>{s.tone}</p></div>
    <button class="row" onclick={() => go(`/styles/${s.id}`)}><span>编辑</span></button>
    <button class="row" onclick={() => act(() => api.copyStyle(s.id))}><span>复制</span><em>改一份自己的</em></button>
    {#if confirmDelete}
      <div class="confirm">
        <p>删除「{s.name}」？已经在用它的故事不受影响。</p>
        <div class="buttons">
          <button onclick={() => (confirmDelete = false)}>取消</button>
          <button class="danger" onclick={() => act(() => api.deleteStyle(s.id))}>删除</button>
        </div>
      </div>
    {:else}
      <button class="row danger" onclick={() => (confirmDelete = true)}><span>删除</span></button>
    {/if}
  </Sheet>
{/if}

<style>
  main {
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  .scroll {
    flex: 1;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    padding: calc(12px + env(safe-area-inset-top, 0px)) 20px 32px;
  }
  header,
  .list,
  .error {
    max-width: 560px;
    margin-inline: auto;
  }
  header {
    display: grid;
    gap: 10px;
    margin-bottom: 18px;
  }
  .title {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
  }
  h1 {
    margin: 10px 0 0;
    font-family: var(--serif);
    font-size: 30px;
    font-weight: 600;
    letter-spacing: 0.06em;
  }
  .plus {
    width: 40px;
    height: 40px;
    font-size: 26px;
    color: var(--accent);
  }
  .lead {
    margin: 0;
    font-size: 13px;
    color: var(--mute);
  }
  .list {
    list-style: none;
    padding: 0;
    display: grid;
    gap: 12px;
  }
  .item {
    display: grid;
    gap: 6px;
    padding: 14px 16px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--sheet);
    color: inherit;
    text-decoration: none;
    -webkit-touch-callout: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .item:active {
    opacity: 0.7;
  }
  .n {
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-family: var(--serif);
    font-size: 17px;
    font-weight: 600;
  }
  .n small {
    font: 11px var(--sans);
    color: var(--mute);
    letter-spacing: 0.08em;
  }
  .t {
    font-size: 12px;
    color: var(--mute);
  }
  .s {
    font: 14px/1.8 var(--serif);
    color: var(--ink);
    opacity: 0.8;
    white-space: pre-line;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .empty {
    padding: 40px 8px;
    text-align: center;
    color: var(--mute);
    font-size: 14px;
    line-height: 1.8;
  }
  .error {
    color: var(--danger);
    font-size: 13px;
  }
</style>
