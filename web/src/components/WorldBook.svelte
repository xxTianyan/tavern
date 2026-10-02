<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { StoryDetail, WorldBook, WorldEntry, WorldEntryInput, WorldLogic, WorldSettings } from '../../../shared/types.ts';
  import * as api from '../lib/api.ts';
  import { autosize } from '../lib/autosize.ts';
  import { hasForeignText, readWorldBookFile, saveFromUrl } from '../lib/files.ts';

  let { story, onback }: { story: StoryDetail; onback: () => void } = $props();

  let book = $state<WorldBook | null>(null);
  let view = $state<'list' | 'edit' | 'settings'>('list');
  let error = $state('');
  let saving = $state(false);
  let fileInput: HTMLInputElement;

  let poll: ReturnType<typeof setTimeout> | undefined;
  async function load() {
    clearTimeout(poll);
    try {
      book = await api.getWorld(story.id);
      // Keep the translation progress moving while it runs.
      if (book.translating && book.translating.done < book.translating.total) poll = setTimeout(load, 3000);
    } catch (err) {
      error = (err as Error).message;
    }
  }
  onMount(load);
  onDestroy(() => clearTimeout(poll));

  async function run(fn: () => Promise<void>) {
    saving = true;
    error = '';
    try {
      await fn();
    } catch (err) {
      error = (err as Error).message;
    } finally {
      saving = false;
    }
  }

  // ----- list -----
  const sources = $derived.by(() => {
    const count = new Map<string, number>();
    for (const e of book?.entries ?? []) if (e.source) count.set(e.source, (count.get(e.source) ?? 0) + 1);
    return [...count];
  });
  const foreign = $derived((book?.entries ?? []).filter(hasForeignText).length);
  const translating = $derived(book?.translating && book.translating.done < book.translating.total ? book.translating : null);
  let removingSource = $state<string | null>(null);

  function importFile(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    fileInput.value = '';
    if (!file) return;
    run(async () => {
      const { name, entries } = await readWorldBookFile(file);
      await api.addWorldEntries(story.id, entries, name || undefined);
      await load();
    });
  }

  const exportBook = () =>
    run(() => saveFromUrl(`/api/stories/${story.id}/world/export`, `${story.title}·世界书.json`));

  const translate = () =>
    run(async () => {
      await api.translateWorld(story.id);
      await load();
    });

  const removeSource = (source: string) =>
    run(async () => {
      await api.deleteWorldSource(story.id, source);
      removingSource = null;
      await load();
    });

  // ----- edit -----
  const LOGIC: { key: WorldLogic; label: string }[] = [
    { key: 'and_any', label: '还要出现其中任意一个' },
    { key: 'and_all', label: '还要全部出现' },
    { key: 'not_any', label: '其中任何一个都不能出现' },
    { key: 'not_all', label: '不能全部同时出现' },
  ];
  type Draft = Omit<WorldEntryInput, 'keys' | 'secondaryKeys'> & { id: number | null; keys: string; secondaryKeys: string };
  let draft = $state<Draft | null>(null);
  let more = $state(false);
  let confirmDelete = $state(false);

  const splitKeys = (s: string) => s.split(/[、，,\n]/).map((k) => k.trim()).filter(Boolean);

  function edit(e: WorldEntry | null) {
    error = '';
    confirmDelete = false;
    const base: WorldEntryInput = e ?? {
      title: '',
      keys: [],
      secondaryKeys: [],
      logic: 'and_any',
      content: '',
      constant: false,
      enabled: true,
      caseSensitive: false,
      order: 100,
      source: '',
    };
    draft = { ...base, id: e?.id ?? null, keys: base.keys.join('、'), secondaryKeys: base.secondaryKeys.join('、') };
    more = !!e && (e.secondaryKeys.length > 0 || e.order !== 100 || e.caseSensitive);
    view = 'edit';
  }

  const saveEntry = () =>
    run(async () => {
      const d = draft!;
      const entry: Partial<WorldEntryInput> = {
        title: d.title,
        keys: splitKeys(d.keys),
        secondaryKeys: splitKeys(d.secondaryKeys),
        logic: d.logic,
        content: d.content,
        constant: d.constant,
        enabled: d.enabled,
        caseSensitive: d.caseSensitive,
        order: Number(d.order),
      };
      if (!entry.content?.trim()) throw new Error('写一点内容吧');
      if (!entry.constant && entry.keys!.length === 0) throw new Error('填写关键词，或者设为常驻');
      if (d.id === null) await api.addWorldEntries(story.id, [entry]);
      else await api.updateWorldEntry(story.id, d.id, entry);
      await load();
      view = 'list';
    });

  const removeEntry = () =>
    run(async () => {
      await api.deleteWorldEntry(story.id, draft!.id!);
      await load();
      view = 'list';
    });

  async function toggle(e: WorldEntry) {
    e.enabled = !e.enabled;
    try {
      await api.updateWorldEntry(story.id, e.id, { enabled: e.enabled });
    } catch (err) {
      e.enabled = !e.enabled;
      error = (err as Error).message;
    }
  }

  // ----- settings -----
  // The budget is kept in tokens; people think in characters (a Chinese character is about 0.75 token).
  const toChars = (tokens: number) => Math.round(tokens / 0.75 / 100) * 100;
  let settings = $state<WorldSettings>({ scanDepth: 3, budget: 2000, recursive: true });
  let chars = $state(2700);
  function openSettings() {
    error = '';
    if (book) settings = { ...book.settings };
    chars = toChars(settings.budget);
    view = 'settings';
  }
  const saveSettings = () =>
    run(async () => {
      const saved = await api.saveWorldSettings(story.id, { ...$state.snapshot(settings), budget: Math.round(chars * 0.75) });
      if (book) book.settings = saved;
      view = 'list';
    });

  const label = (e: WorldEntry) => e.title || e.keys[0] || '未命名';
</script>

{#if view === 'list'}
  <div class="head">
    <h2>世界书</h2>
    <p>正文里出现关键词时，相关的设定会自动提醒 AI。常驻的条目每一段都会用到。</p>
  </div>
  <div class="panel">
    {#if book}
      <div class="tools">
        <button onclick={() => edit(null)}>＋ 新条目</button>
        <button disabled={saving} onclick={() => fileInput.click()}>导入</button>
        {#if book.entries.length > 0}<button disabled={saving} onclick={exportBook}>导出</button>{/if}
      </div>
      <button class="row" onclick={openSettings}>
        <span>扫描范围</span><em>最近 {book.settings.scanDepth} 段 · 约 {toChars(book.settings.budget)} 字</em>
      </button>
      {#if translating}
        <p class="note">正在翻译：{translating.done} / {translating.total}</p>
      {:else if book.translating && book.translating.failed > 0}
        <p class="note warn">有 {book.translating.failed} 条没有翻译成功，可以再试一次。</p>
      {/if}
      {#if foreign > 0 && !translating}
        <button class="row" disabled={saving} onclick={translate}>
          <span>翻译成中文</span><em>{foreign} 条含外文；外文关键词碰不到中文正文</em>
        </button>
      {/if}

      {#each book.entries as e (e.id)}
        <div class="entry" class:off={!e.enabled}>
          <button class="main" onclick={() => edit(e)}>
            <span class="t">
              {label(e)}
              {#if e.constant}<i>常驻</i>{/if}
              {#if book.lastUsed.includes(e.id)}<i class="used">上一段用到</i>{/if}
            </span>
            <span class="k">{e.constant && e.keys.length === 0 ? '不需要关键词' : e.keys.join('、')}</span>
          </button>
          <button class="switch" class:on={e.enabled} aria-label={e.enabled ? '停用' : '启用'} onclick={() => toggle(e)}>
            {e.enabled ? '启用' : '停用'}
          </button>
        </div>
      {:else}
        <p class="note">还没有条目。可以自己写，也可以导入 SillyTavern 的世界书或带世界书的角色卡。</p>
      {/each}


      {#if sources.length > 0}
        <p class="label">导入的世界书</p>
        {#each sources as [source, n] (source)}
          {#if removingSource === source}
            <div class="confirm">
              <p>删除来自"{source}"的 {n} 条条目？</p>
              <div class="buttons">
                <button onclick={() => (removingSource = null)}>取消</button>
                <button class="danger" onclick={() => removeSource(source)}>删除</button>
              </div>
            </div>
          {:else}
            <div class="row">
              <span>{source}<small>{n} 条 · 再次导入同名的世界书会替换它</small></span>
              <button class="link danger" onclick={() => (removingSource = source)}>删除</button>
            </div>
          {/if}
        {/each}
      {/if}
    {:else if !error}
      <p class="note">载入中……</p>
    {/if}
  </div>
  {#if error}<p class="error">{error}</p>{/if}
  <div class="actions"><button class="back" onclick={onback}>返回</button></div>
{:else if view === 'edit' && draft}
  <div class="head">
    <h2>{draft.id === null ? '新条目' : '编辑条目'}</h2>
    <p>{draft.source ? `来自"${draft.source}"` : '正文里出现任意一个关键词，就会用到这条设定。'}</p>
  </div>
  <div class="panel">
    <p class="label">名称</p>
    <input id="world-title" bind:value={draft.title} placeholder="例如：雾港" />
    <p class="label">关键词（用顿号或逗号隔开）</p>
    <input id="world-keys" bind:value={draft.keys} placeholder="雾港、港口" disabled={draft.constant} />
    <p class="label">内容</p>
    <textarea id="world-content" bind:value={draft.content} use:autosize={draft.content} rows="3" placeholder="用到这条时 AI 会看到的设定。"></textarea>
    <label class="check"><input type="checkbox" bind:checked={draft.constant} />常驻：每一段都用，不需要关键词</label>
    <label class="check"><input type="checkbox" bind:checked={draft.enabled} />启用</label>

    <button class="more" onclick={() => (more = !more)}>{more ? '收起更多选项' : '更多选项'}</button>
    {#if more}
      <p class="label">次要关键词（可选）</p>
      <input id="world-secondary" bind:value={draft.secondaryKeys} placeholder="和关键词一起判断" />
      <div class="chips">
        {#each LOGIC as l (l.key)}
          <button class="chip" class:on={draft.logic === l.key} onclick={() => (draft!.logic = l.key)}>{l.label}</button>
        {/each}
      </div>
      <p class="label">顺序（数字越大越靠后、越优先，默认 100）</p>
      <input id="world-order" type="number" inputmode="numeric" bind:value={draft.order} />
      <label class="check"><input type="checkbox" bind:checked={draft.caseSensitive} />区分英文大小写</label>
      <p class="hint">关键词写成 /……/ 的形式时按正则表达式匹配。</p>
    {/if}

    {#if draft.id !== null}
      {#if confirmDelete}
        <div class="confirm">
          <p>删除这个条目？</p>
          <div class="buttons">
            <button onclick={() => (confirmDelete = false)}>取消</button>
            <button class="danger" onclick={removeEntry}>删除</button>
          </div>
        </div>
      {:else}
        <button class="row danger" onclick={() => (confirmDelete = true)}><span>删除这个条目</span></button>
      {/if}
    {/if}
  </div>
  {#if error}<p class="error">{error}</p>{/if}
  <div class="actions">
    <button class="back" onclick={() => ((view = 'list'), (error = ''))}>返回</button>
    <button class="save" disabled={saving} onclick={saveEntry}>{saving ? '正在保存……' : '保存'}</button>
  </div>
{:else}
  <div class="head">
    <h2>扫描范围</h2>
    <p>决定在多少正文里找关键词，以及世界书最多占用多少篇幅。</p>
  </div>
  <div class="panel">
    <p class="label">在最近几段正文里找关键词</p>
    <input id="world-depth" type="number" inputmode="numeric" min="1" max="20" bind:value={settings.scanDepth} />
    <p class="label">世界书最多占用多少字</p>
    <input id="world-budget" type="number" inputmode="numeric" min="300" max="10000" step="100" bind:value={chars} />
    <p class="hint">超出时，常驻条目优先，其次是顺序数字大的条目。</p>
    <label class="check"><input type="checkbox" bind:checked={settings.recursive} />连锁触发：被用到的条目内容里出现别的关键词，也一起用上</label>
  </div>
  {#if error}<p class="error">{error}</p>{/if}
  <div class="actions">
    <button class="back" onclick={() => ((view = 'list'), (error = ''))}>返回</button>
    <button class="save" disabled={saving} onclick={saveSettings}>{saving ? '正在保存……' : '保存'}</button>
  </div>
{/if}

<input bind:this={fileInput} type="file" accept=".json,.png,application/json,image/png" hidden onchange={importFile} />

<style>
  .panel {
    display: grid;
    gap: 8px;
    padding-top: 6px;
    max-height: 58vh;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
  }
  .label {
    margin: 8px 0 0;
    font-size: 12px;
    letter-spacing: 0.08em;
    color: var(--mute);
  }
  .note,
  .hint {
    margin: 4px 0;
    font-size: 13px;
    line-height: 1.7;
    color: var(--mute);
  }
  .note.warn {
    color: var(--danger);
  }
  .row small {
    display: block;
    margin-top: 2px;
    font-size: 12px;
    color: var(--mute);
  }
  .row:disabled {
    opacity: 0.5;
  }
  .entry {
    display: flex;
    align-items: center;
    gap: 10px;
    border-bottom: 1px solid var(--line);
  }
  .entry.off .main {
    opacity: 0.45;
  }
  .main {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 2px;
    padding: 11px 2px;
    text-align: left;
  }
  .t {
    font-size: 15px;
  }
  .t i {
    margin-left: 6px;
    font-style: normal;
    font-size: 11px;
    padding: 1px 6px;
    border-radius: 8px;
    border: 1px solid var(--line);
    color: var(--mute);
  }
  .t i.used {
    border-color: var(--accent-line);
    color: var(--accent);
  }
  .k {
    font-size: 12px;
    color: var(--mute);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .switch {
    flex: none;
    font-size: 12px;
    padding: 4px 10px;
    border-radius: 12px;
    border: 1px solid var(--line);
    color: var(--mute);
  }
  .switch.on {
    border-color: var(--accent-line);
    color: var(--accent);
  }
  .tools {
    display: flex;
    gap: 8px;
    padding: 4px 0;
  }
  .tools button {
    flex: 1;
    padding: 9px;
    border-radius: 18px;
    border: 1px solid var(--line);
    font-size: 14px;
  }
  .link {
    flex: none;
    font-size: 14px;
  }
  input:not([type='checkbox']),
  textarea {
    width: 100%;
    font: 16px/1.7 var(--sans);
    color: var(--ink);
    background: var(--field);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 7px 10px;
    outline: none;
    resize: none;
  }
  input:disabled {
    opacity: 0.5;
  }
  textarea {
    font-family: var(--serif);
  }
  ::placeholder {
    color: var(--mute);
  }
  .check {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    font-size: 14px;
    line-height: 1.6;
    padding-top: 4px;
  }
  .check input {
    margin-top: 4px;
    accent-color: var(--accent);
  }
  .more {
    justify-self: start;
    font-size: 14px;
    color: var(--accent);
    padding: 6px 0;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .chip {
    padding: 5px 12px;
    border-radius: 16px;
    border: 1px solid var(--line);
    font-size: 13px;
  }
  .chip.on {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
  }
  .error {
    margin: 8px 0 0;
    font-size: 13px;
    color: var(--danger);
  }
  .actions {
    display: flex;
    gap: 10px;
    padding-top: 12px;
  }
  .actions button {
    flex: 1;
    padding: 10px;
    border-radius: 20px;
    font-size: 15px;
  }
  .back {
    border: 1px solid var(--line);
  }
  .save {
    background: var(--accent);
    color: var(--on-accent);
  }
</style>
