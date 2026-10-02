<script lang="ts">
  import { onMount } from 'svelte';
  import type { StorySummary } from '../../../shared/types.ts';
  import * as api from '../lib/api.ts';
  import { go } from '../lib/router.svelte.ts';
  import { longpress } from '../lib/longpress.ts';
  import Sheet from '../components/Sheet.svelte';
  import TabBar from '../components/TabBar.svelte';

  type Shelf = 'active' | 'favorite' | 'archived' | 'all';
  const shelves: { key: Shelf; label: string }[] = [
    { key: 'active', label: '进行中' },
    { key: 'favorite', label: '收藏' },
    { key: 'archived', label: '已归档' },
    { key: 'all', label: '全部' },
  ];

  let stories = $state<StorySummary[] | null>(null);
  let shelf = $state<Shelf>('active');
  let query = $state('');
  let picked = $state<StorySummary | null>(null);
  let confirmDelete = $state(false);
  let error = $state('');

  async function load() {
    try {
      stories = await api.listStories();
      error = '';
    } catch {
      error = '连不上服务器，请确认电脑上的服务已经启动';
    }
  }
  onMount(load);

  const visible = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return (stories ?? []).filter((s) => {
      if (shelf === 'active' && s.archived) return false;
      if (shelf === 'favorite' && !s.favorite) return false;
      if (shelf === 'archived' && !s.archived) return false;
      if (!q) return true;
      return [s.title, s.lastLine, ...s.tags].some((t) => t.toLowerCase().includes(q));
    });
  });

  const empty: Record<Shelf, string> = {
    active: '还没有正在写的故事。点右下角开始一个。',
    favorite: '长按一本书，可以把它加入收藏。',
    archived: '写完或暂时不读的故事，可以长按归档到这里。',
    all: '还没有故事。点右下角开始第一个。',
  };

  function when(iso: string): string {
    const d = new Date(iso);
    const diff = (Date.now() - d.getTime()) / 60000;
    if (diff < 2) return '刚刚';
    if (diff < 60) return `${Math.floor(diff)} 分钟前`;
    const today = new Date();
    const hm = d.toTimeString().slice(0, 5);
    if (d.toDateString() === today.toDateString()) return `今天 ${hm}`;
    const yesterday = new Date(today.getTime() - 86400000);
    if (d.toDateString() === yesterday.toDateString()) return `昨天 ${hm}`;
    return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
  }

  function pick(s: StorySummary) {
    picked = s;
    confirmDelete = false;
  }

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
      <h1>故事</h1>
      <input class="search" type="search" id="story-search" placeholder="搜索故事或标签" bind:value={query} />
      <div class="tabs" role="tablist">
        {#each shelves as s}
          <button role="tab" aria-selected={shelf === s.key} class:on={shelf === s.key} onclick={() => (shelf = s.key)}>
            {s.label}
          </button>
        {/each}
      </div>
    </header>

    {#if error}<p class="note">{error}</p>{/if}

    {#if stories}
      <ul class="books">
        {#each visible as s (s.id)}
          <li>
            <a class="book" href="#/story/{s.openId}" use:longpress={() => pick(s)}>
              <span class="spine" style:background={s.cover}>{s.title.slice(0, 1)}</span>
              <span class="info">
                <span class="t">
                  {s.title}{#if s.favorite}<span class="star" aria-label="已收藏">★</span>{/if}
                  {#if s.branchCount > 1}<span class="branches">{s.branchCount} 条分支</span>{/if}
                </span>
                <span class="c">{s.chapter} · {when(s.activeAt)}</span>
                <span class="l">{s.lastLine}</span>
              </span>
            </a>
          </li>
        {:else}
          <li class="note">{query ? '没有找到匹配的故事。' : empty[shelf]}</li>
        {/each}
      </ul>
      {#if visible.length > 0}<p class="hint">长按一本书可以收藏、复制、归档或删除</p>{/if}
    {/if}
  </div>

  <a class="fab" href="#/new">＋ 新建故事</a>
  <TabBar active="library" />
</main>

{#if picked}
  {@const s = picked}
  <Sheet label="故事操作" onclose={() => (picked = null)}>
    <div class="head">
      <h2>{s.title}</h2>
      <p>{s.chapter}</p>
    </div>
    <button class="row" onclick={() => go(`/story/${s.openId}`)}><span>打开</span></button>
    <button class="row" onclick={() => act(() => api.updateStory(s.id, { favorite: !s.favorite }))}>
      <span>{s.favorite ? '取消收藏' : '收藏'}</span>
    </button>
    <button class="row" onclick={() => act(() => api.copyStory(s.openId))}>
      <span>复制</span><em>{s.branchCount > 1 ? '复制最近读的分支，成为独立的新故事' : '得到一个完全独立的副本'}</em>
    </button>
    <button class="row" onclick={() => act(() => api.updateStory(s.id, { archived: !s.archived }))}>
      <span>{s.archived ? '取消归档' : '归档'}</span>
    </button>
    {#if confirmDelete}
      <div class="confirm">
        <p>
          删除《{s.title}》{s.branchCount > 1 ? `和它的全部 ${s.branchCount} 条分支` : ''}？正文、记忆和设定都会被删除，无法恢复。
        </p>
        <div class="buttons">
          <button onclick={() => (confirmDelete = false)}>取消</button>
          <button class="danger" onclick={() => act(() => api.deleteStory(s.id, true))}>删除</button>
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
    position: relative;
  }
  .scroll {
    flex: 1;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    padding: calc(12px + env(safe-area-inset-top, 0px)) 20px 96px;
  }
  header,
  .books,
  .note,
  .hint {
    max-width: 560px;
    margin-inline: auto;
  }
  header {
    display: grid;
    gap: 14px;
    margin-bottom: 8px;
  }
  h1 {
    margin: 10px 0 0;
    font-family: var(--serif);
    font-size: 30px;
    font-weight: 600;
    letter-spacing: 0.06em;
  }
  .search {
    width: 100%;
    font: 16px var(--sans);
    color: var(--ink);
    background: var(--field);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 8px 12px;
    outline: none;
    -webkit-appearance: none;
  }
  .search::placeholder {
    color: var(--mute);
  }
  .tabs {
    display: flex;
    gap: 20px;
    border-bottom: 1px solid var(--line);
  }
  .tabs button {
    padding: 2px 0 9px;
    font-size: 14px;
    color: var(--mute);
    border-bottom: 2px solid transparent;
    margin-bottom: -1px;
  }
  .tabs button.on {
    color: var(--ink);
    border-bottom-color: var(--accent);
  }
  .books {
    list-style: none;
    padding: 0;
    display: grid;
  }
  .book {
    display: flex;
    gap: 14px;
    padding: 16px 0;
    border-bottom: 1px solid var(--line);
    color: inherit;
    text-decoration: none;
    -webkit-touch-callout: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .book:active {
    opacity: 0.7;
  }
  .spine {
    flex: none;
    width: 46px;
    height: 64px;
    border-radius: 3px 7px 7px 3px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--serif);
    font-size: 16px;
    color: #f6efe2;
    box-shadow: inset 4px 0 0 rgba(0, 0, 0, 0.18);
  }
  .info {
    display: grid;
    gap: 3px;
    min-width: 0;
    align-content: center;
  }
  .t {
    font-family: var(--serif);
    font-size: 17px;
    font-weight: 600;
  }
  .branches {
    margin-left: 8px;
    padding: 1px 7px;
    border-radius: 8px;
    font-family: var(--sans);
    font-size: 11px;
    font-weight: 400;
    color: var(--accent);
    background: var(--highlight);
    vertical-align: 2px;
  }
  .star {
    margin-left: 6px;
    font-size: 12px;
    color: var(--accent);
    vertical-align: 2px;
  }
  .c {
    font-size: 12px;
    color: var(--mute);
  }
  .l {
    font-family: var(--serif);
    font-size: 13px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .note {
    padding: 40px 8px;
    text-align: center;
    color: var(--mute);
    font-size: 14px;
    line-height: 1.8;
  }
  .hint {
    padding-top: 16px;
    text-align: center;
    font-size: 12px;
    color: var(--mute);
  }
  .fab {
    position: absolute;
    right: 20px;
    bottom: calc(72px + env(safe-area-inset-bottom, 0px));
    padding: 11px 20px;
    border-radius: 24px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 15px;
    text-decoration: none;
    box-shadow: 0 6px 20px rgba(60, 40, 20, 0.22);
  }
</style>
