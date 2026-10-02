<script lang="ts">
  import { onMount } from 'svelte';
  import type { Character, CharacterKind } from '../../../shared/types.ts';
  import * as api from '../lib/api.ts';
  import { go } from '../lib/router.svelte.ts';
  import { draft } from '../lib/draft.svelte.ts';
  import { readCardFile, saveFromUrl } from '../lib/files.ts';
  import { longpress } from '../lib/longpress.ts';
  import Avatar from '../components/Avatar.svelte';
  import Sheet from '../components/Sheet.svelte';
  import TabBar from '../components/TabBar.svelte';

  let { kind }: { kind: CharacterKind } = $props();

  let all = $state<Character[] | null>(null);
  let adding = $state(false);
  let picked = $state<Character | null>(null);
  let confirmDelete = $state(false);
  let error = $state('');
  let fileInput: HTMLInputElement;

  async function load() {
    try {
      all = await api.listCharacters();
    } catch {
      error = '连不上 Tavern 服务';
    }
  }
  onMount(load);

  const list = $derived((all ?? []).filter((c) => c.kind === kind));
  const label = $derived(kind === 'persona' ? '身份' : '角色');

  async function importFile(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    (e.currentTarget as HTMLInputElement).value = '';
    adding = false;
    if (!file) return;
    try {
      draft.value = await readCardFile(file, kind);
      go(`/characters/new/${kind}`);
    } catch (err) {
      error = (err as Error).message;
    }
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

  async function exportCard(c: Character, format: 'png' | 'json') {
    picked = null;
    try {
      await saveFromUrl(`/api/characters/${c.id}/export?format=${format}`, `${c.name}.${format}`);
    } catch (err) {
      error = (err as Error).message;
    }
  }
</script>

<main>
  <div class="scroll">
    <header>
      <div class="title">
        <h1>角色</h1>
        <button class="plus" aria-label="添加{label}" onclick={() => (adding = true)}>＋</button>
      </div>
      <div class="seg" role="tablist">
        <a role="tab" href="#/characters" aria-selected={kind === 'character'} class:on={kind === 'character'}>角色</a>
        <a role="tab" href="#/characters/persona" aria-selected={kind === 'persona'} class:on={kind === 'persona'}>我的身份</a>
      </div>
      {#if kind === 'persona'}<p class="lead">你在故事里扮演的人。不同的故事可以用不同的身份。</p>{/if}
    </header>

    {#if error}<p class="error">{error}</p>{/if}

    {#if all}
      <ul class="cards">
        {#each list as c (c.id)}
          <li>
            <a class="card" href="#/characters/{c.id}" use:longpress={() => ((picked = c), (confirmDelete = false))}>
              <Avatar name={c.name} color={c.color} url={c.avatarUrl} size={48} />
              <span class="n">{c.name}</span>
              <span class="d">{c.summary || c.personality || '还没有简介'}</span>
            </a>
          </li>
        {:else}
          <li class="empty">
            {kind === 'persona' ? '还没有身份。点右上角的 ＋ 写下你想扮演的人。' : '还没有角色。点右上角的 ＋ 导入角色卡，或者让 AI 帮你构思。'}
          </li>
        {/each}
      </ul>
    {/if}
  </div>
  <TabBar active="characters" />
</main>

<input
  bind:this={fileInput}
  type="file"
  accept=".png,.json,image/png,application/json"
  hidden
  onchange={importFile}
/>

{#if adding}
  <Sheet label="添加{label}" onclose={() => (adding = false)}>
    <div class="head"><h2>添加{label}</h2></div>
    <button class="row" onclick={() => fileInput.click()}><span>导入角色卡</span><em>SillyTavern 的 PNG 或 JSON</em></button>
    <button class="row" onclick={() => go(`/characters/generate/${kind}`)}><span>一句话生成</span><em>AI 给出几个候选</em></button>
    <button class="row" onclick={() => ((draft.value = null), go(`/characters/new/${kind}`))}>
      <span>手写</span><em>只填关键几项</em>
    </button>
  </Sheet>
{/if}

{#if picked}
  {@const c = picked}
  <Sheet label="角色操作" onclose={() => (picked = null)}>
    <div class="head"><h2>{c.name}</h2><p>{c.summary}</p></div>
    <button class="row" onclick={() => go(`/characters/${c.id}`)}><span>编辑</span></button>
    <button class="row" onclick={() => exportCard(c, 'png')}><span>导出 PNG 角色卡</span><em>可以导入 SillyTavern</em></button>
    <button class="row" onclick={() => exportCard(c, 'json')}><span>导出 JSON</span></button>
    <button class="row" onclick={() => act(() => api.copyCharacter(c.id))}><span>复制</span></button>
    {#if confirmDelete}
      <div class="confirm">
        <p>删除「{c.name}」？已经在故事里出场的角色不受影响。</p>
        <div class="buttons">
          <button onclick={() => (confirmDelete = false)}>取消</button>
          <button class="danger" onclick={() => act(() => api.deleteCharacter(c.id))}>删除</button>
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
  .cards,
  .error {
    max-width: 560px;
    margin-inline: auto;
  }
  header {
    display: grid;
    gap: 14px;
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
  .seg {
    display: flex;
    background: var(--highlight);
    border-radius: 10px;
    padding: 3px;
  }
  .seg a {
    flex: 1;
    text-align: center;
    padding: 6px 0;
    border-radius: 8px;
    font-size: 14px;
    color: var(--mute);
    text-decoration: none;
  }
  .seg a.on {
    background: var(--sheet);
    color: var(--ink);
  }
  .lead {
    margin: 0;
    font-size: 13px;
    color: var(--mute);
  }
  .cards {
    list-style: none;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 12px;
  }
  .card {
    height: 100%;
    display: grid;
    align-content: start;
    gap: 8px;
    padding: 14px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--sheet);
    color: inherit;
    text-decoration: none;
    -webkit-touch-callout: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .card:active {
    opacity: 0.7;
  }
  .n {
    font-family: var(--serif);
    font-size: 16px;
    font-weight: 600;
  }
  .d {
    font-size: 12px;
    line-height: 1.6;
    color: var(--mute);
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .empty {
    grid-column: 1 / -1;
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
