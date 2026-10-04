<script lang="ts">
  import { onMount } from 'svelte';
  import type { BranchInfo, ModelStatus, Pov, StoryDetail, StoryMemory, StoryState, Style } from '../../../shared/types.ts';
  import { go } from '../lib/router.svelte.ts';
  import { chineseNumber } from '../../../shared/numerals.ts';
  import * as api from '../lib/api.ts';
  import { saveFromUrl } from '../lib/files.ts';
  import { autosize } from '../lib/autosize.ts';
  import Sheet from './Sheet.svelte';
  import WorldBook from './WorldBook.svelte';

  let { story, status, onclose, onclear, onsaved }: {
    story: StoryDetail;
    status: ModelStatus | null;
    onclose: () => void;
    onclear: () => void;
    onsaved: (story: StoryDetail) => void;
  } = $props();

  type View = 'menu' | 'settings' | 'state' | 'memory' | 'branches' | 'export' | 'world';
  let view = $state<View>('menu');
  let confirming = $state(false);
  let saving = $state(false);
  let error = $state('');

  // ----- memory -----
  let memory = $state<StoryMemory | null>(null);
  async function loadMemory() {
    try {
      memory = (await api.getMemory(story.id)).memory;
    } catch {
      memory = null;
    }
  }
  onMount(loadMemory);

  const memoryLine = $derived.by(() => {
    if (!memory) return '';
    if (memory.failed) return '上次整理失败';
    if (memory.pending) return '正在整理……';
    return memory.state ? '已整理' : '还没有内容';
  });

  // ----- settings -----
  let title = $state('');
  let styles = $state<Style[]>([]);
  // A style picked from the library to replace the story's copy; 0 drops it, null keeps the copy.
  let styleId = $state<number | null>(null);
  let pov = $state<Pov>('second');
  let note = $state('');

  const chapter = $derived(story.chapters[story.chapters.length - 1]);
  const povLabel: Record<Pov, string> = { second: '第二人称', first: '第一人称', third: '第三人称' };

  function open(next: View) {
    error = '';
    if (next === 'settings') {
      title = story.title;
      styleId = null;
      pov = story.pov;
      api.listStyles().then((list) => (styles = list), () => (styles = []));
      note = story.authorNote;
    }
    if (next === 'state') stateDraft = structuredClone($state.snapshot(memory?.state) ?? blankState());
    if (next === 'branches') loadBranches();
    if (next === 'memory') {
      synopsis = memory?.synopsis ?? '';
      reviews = (memory?.summaries ?? []).map((s) => ({ ...s }));
    }
    view = next;
  }

  async function run(fn: () => Promise<void>) {
    saving = true;
    error = '';
    try {
      await fn();
      view = 'menu';
    } catch (err) {
      error = (err as Error).message;
    } finally {
      saving = false;
    }
  }

  const saveSettings = () =>
    run(async () => {
      const name = title.trim() || story.title;
      const picked = styles.find((s) => s.id === styleId);
      await api.updateStory(story.id, { title: name, styleId: styleId === 0 ? 0 : picked?.id, pov, authorNote: note });
      const writingStyle = picked
        ? { name: picked.name, tone: picked.tone, sample: picked.sample, rules: picked.rules, pov: picked.pov }
        : styleId === 0
          ? null
          : story.writingStyle;
      onsaved({ ...story, title: name, writingStyle, pov, authorNote: note.trim() });
    });

  // ----- state -----
  function blankState(): StoryState {
    return { time: '', place: '', present: [], people: [], relations: [], open: [], items: [], facts: [], hidden: [] };
  }
  let stateDraft = $state<StoryState>(blankState());
  const lists: { key: 'present' | 'people' | 'relations' | 'open' | 'items' | 'facts' | 'hidden'; label: string }[] = [
    { key: 'present', label: '在场人物' },
    { key: 'people', label: '人物档案' },
    { key: 'relations', label: '人物关系' },
    { key: 'open', label: '未解决的事' },
    { key: 'items', label: '重要物品' },
    { key: 'facts', label: '要记住的事实' },
    { key: 'hidden', label: '只有作者知道的隐情' },
  ];
  const saveStateDraft = () =>
    run(async () => {
      await api.saveState(story.id, $state.snapshot(stateDraft));
      await loadMemory();
    });

  // ----- 前情提要 and chapter reviews -----
  let synopsis = $state('');
  let reviews = $state<StoryMemory['summaries']>([]);
  const saveMemoryDraft = () =>
    run(async () => {
      if (synopsis.trim() !== (memory?.synopsis ?? '')) await api.saveSynopsis(story.id, synopsis);
      for (const r of reviews) {
        const old = memory?.summaries.find((s) => s.id === r.id);
        if (old && old.text !== r.text.trim()) await api.updateSummary(story.id, r.id, r.text);
      }
      await loadMemory();
    });
  async function removeReview(sid: number) {
    await api.deleteSummary(story.id, sid);
    reviews = reviews.filter((r) => r.id !== sid);
    await loadMemory();
  }

  // ----- branches -----
  let branches = $state<(BranchInfo & { draft: string })[]>([]);
  let deleting = $state<number | null>(null);
  async function loadBranches() {
    branches = (await api.listBranches(story.id)).map((b) => ({ ...b, draft: b.name }));
  }
  const saveBranches = () =>
    run(async () => {
      for (const b of branches) {
        const name = b.draft.trim();
        if (name && name !== b.name) await api.updateStory(b.id, { branchName: name });
      }
      const mine = branches.find((b) => b.id === story.id);
      if (mine && mine.draft.trim()) onsaved({ ...story, branchName: mine.draft.trim() });
    });
  async function removeBranch(id: number) {
    error = '';
    try {
      await api.deleteStory(id);
      deleting = null;
      if (id === story.id) {
        const other = branches.find((b) => b.id !== id);
        onclose();
        go(other ? `/story/${other.id}` : '/', true);
        return;
      }
      await loadBranches();
      onsaved({ ...story, branchCount: branches.length });
    } catch (err) {
      error = (err as Error).message;
    }
  }
  function openBranch(id: number) {
    onclose();
    if (id !== story.id) go(`/story/${id}`);
  }

  // ----- export -----
  async function exportAs(kind: 'family' | 'branch' | 'text') {
    error = '';
    const query = kind === 'text' ? '?format=text' : kind === 'branch' ? '?branch=1' : '';
    const name = kind === 'branch' ? `${story.title}·${story.branchName}` : story.title;
    try {
      await saveFromUrl(`/api/stories/${story.id}/export${query}`, `${name}.${kind === 'text' ? 'txt' : 'json'}`);
    } catch (err) {
      error = (err as Error).message;
    }
  }

  async function retryMemory() {
    await api.retryMemory(story.id);
    if (memory) memory.failed = null;
    setTimeout(loadMemory, 5000);
  }
</script>

<Sheet {onclose} label="更多">
  {#if view === 'menu'}
    <div class="head">
      <h2>第{chineseNumber(chapter.no)}章 · {chapter.name}</h2>
      <p>{chapter.scene || '场景整理中'} · 已写 {story.beats.length} 段</p>
    </div>
    <button class="row" onclick={() => open('state')}>
      <span>故事状态</span><em>{memoryLine}</em>
    </button>
    <button class="row" onclick={() => open('memory')}>
      <span>前情提要</span><em>{memory?.synopsis ? '已生成' : '故事长了以后自动生成'}{memory?.summaries.length ? ` · ${memory.summaries.length} 章回顾` : ''}</em>
    </button>
    {#if memory?.failed}
      <button class="row warn" onclick={retryMemory}><span>{memory.failed}</span><em>重试</em></button>
    {/if}
    <button class="row" onclick={() => open('world')}>
      <span>世界书</span><em>出现关键词时自动提醒 AI 的设定</em>
    </button>
    <button class="row" onclick={() => open('settings')}>
      <span>故事设置</span><em>{story.writingStyle?.name ?? '不用文风'} · {povLabel[story.pov]}{story.authorNote ? ' · 有作者备注' : ''}</em>
    </button>
    <button class="row" onclick={() => open('branches')}>
      <span>故事分支</span><em>{story.branchCount > 1 ? `${story.branchName} · 共 ${story.branchCount} 条` : '只有主线'}</em>
    </button>
    <button class="row" onclick={() => open('export')}>
      <span>导出</span><em>保存成文件，可以在设置里导入</em>
    </button>
    <div class="row"><span>登场角色</span><em>{story.characters.map((c) => c.name).join('、') || '只有你'}</em></div>
    <div class="row">
      <span>模型</span>
      <em>{#if !status}检查中……{:else if status.ok}{status.name} · 已连接{:else}连不上 · 在设置里查看{/if}</em>
    </div>
    {#if confirming}
      <div class="confirm">
        <p>清空这个故事的全部正文，从开场重新写？</p>
        <div class="buttons">
          <button onclick={() => (confirming = false)}>取消</button>
          <button class="danger" onclick={onclear}>清空重来</button>
        </div>
      </div>
    {:else}
      <button class="row danger" onclick={() => (confirming = true)}><span>清空正文，重新开始</span></button>
    {/if}
  {:else if view === 'settings'}
    <div class="head"><h2>故事设置</h2><p>修改后，从下一段开始生效。</p></div>
    <div class="panel">
      <p class="label">故事名称</p>
      <input id="settings-title" bind:value={title} />
      <p class="label">作者备注</p>
      <textarea
        id="settings-note"
        bind:value={note}
        use:autosize={note}
        rows="2"
        placeholder="写给 AI 的导演提示，例如：接下来让沈既白慢慢放下戒备。不会出现在正文里。"
      ></textarea>
      <p class="label">文风</p>
      <div class="chips">
        <button class="chip" class:on={styleId === null ? !story.writingStyle : styleId === 0} onclick={() => (styleId = 0)}
          >不用文风</button
        >
        {#each styles as s (s.id)}
          <button
            class="chip"
            class:on={styleId === null ? s.name === story.writingStyle?.name : styleId === s.id}
            onclick={() => (styleId = s.id)}>{s.name}</button
          >
        {/each}
      </div>
      <p class="hint">
        {story.writingStyle ? `现在用的是"${story.writingStyle.name}"选定时的样子。` : '这个故事没有用文风，AI 用自己的写法。'}在文风库里改过文风后，在这里重新点一下，就会用上新的版本。
      </p>
      <p class="label">视角</p>
      <div class="chips">
        {#each Object.entries(povLabel) as [key, label]}
          <button class="chip" class:on={pov === key} onclick={() => (pov = key as Pov)}>{label}</button>
        {/each}
      </div>
    </div>
  {:else if view === 'state'}
    <div class="head">
      <h2>故事状态</h2>
      <p>每写一段，后台会自动更新。这里的内容会提醒 AI 记住当下的情况，可以直接修改。</p>
    </div>
    <div class="panel">
      <div class="pair">
        <label><span class="label">时间</span><input id="state-time" bind:value={stateDraft.time} placeholder="深夜" /></label>
        <label><span class="label">地点</span><input id="state-place" bind:value={stateDraft.place} placeholder="旧港区码头" /></label>
      </div>
      {#each lists as l (l.key)}
        <p class="label">{l.label}</p>
        {#each stateDraft[l.key] as _, i}
          <div class="item">
            <textarea id="state-{l.key}-{i}" rows="1" bind:value={stateDraft[l.key][i]} use:autosize={stateDraft[l.key][i]}></textarea>
            <button aria-label="删除" onclick={() => stateDraft[l.key].splice(i, 1)}>×</button>
          </div>
        {/each}
        <button class="add" onclick={() => stateDraft[l.key].push('')}>＋ 添加</button>
      {/each}
    </div>
  {:else if view === 'branches'}
    <div class="head">
      <h2>故事分支</h2>
      <p>长按任意一段，选"从这里分支"或"另存为新故事"，就会多出一条分支。名字可以直接修改。</p>
    </div>
    <div class="panel">
      {#each branches as b (b.id)}
        <div class="branch" class:current={b.id === story.id}>
          <input id="branch-{b.id}" bind:value={b.draft} aria-label="分支名称" />
          <p class="meta">
            {b.fromSeq ? `从第 ${b.fromSeq} 段分出` : '最初的故事'} · {b.chapter} · 共 {b.beats} 段{b.id === story.id ? ' · 正在读' : ''}
          </p>
          {#if deleting === b.id}
            <div class="confirm">
              <p>删除"{b.name}"？这条分支的正文和记忆会被删除，其他分支不受影响。</p>
              <div class="buttons">
                <button onclick={() => (deleting = null)}>取消</button>
                <button class="danger" onclick={() => removeBranch(b.id)}>删除</button>
              </div>
            </div>
          {:else}
            <div class="branch-actions">
              {#if b.id !== story.id}<button onclick={() => openBranch(b.id)}>切换到这条</button>{/if}
              {#if branches.length > 1}<button class="danger" onclick={() => (deleting = b.id)}>删除</button>{/if}
            </div>
          {/if}
        </div>
      {/each}
    </div>
  {:else if view === 'world'}
    <WorldBook {story} onback={() => (view = 'menu')} />
  {:else if view === 'export'}
    <div class="head">
      <h2>导出</h2>
      <p>故事文件包含设定、角色、正文的所有版本和记忆，可以在"设置"里导入，换一台电脑也能接着写。</p>
    </div>
    <button class="row" onclick={() => exportAs('family')}>
      <span>导出整个故事</span><em>{story.branchCount > 1 ? `包含全部 ${story.branchCount} 条分支` : '故事文件'}</em>
    </button>
    {#if story.branchCount > 1}
      <button class="row" onclick={() => exportAs('branch')}>
        <span>只导出这条分支</span><em>{story.branchName} · 导入后成为独立的故事</em>
      </button>
    {/if}
    <button class="row" onclick={() => exportAs('text')}>
      <span>导出为文本</span><em>{story.branchCount > 1 ? `${story.branchName}的正文` : '只有正文'}，方便在别处阅读</em>
    </button>
  {:else}
    <div class="head">
      <h2>前情提要</h2>
      <p>较早的正文会被浓缩在这里，让 AI 在长故事里也不忘事。可以直接修改。</p>
    </div>
    <div class="panel">
      <textarea
        id="memory-synopsis"
        class="prose"
        bind:value={synopsis}
        use:autosize={synopsis}
        rows="2"
        placeholder="故事还不够长，暂时不需要前情提要。"
      ></textarea>
      {#if reviews.length > 0}
        <p class="label">章节回顾</p>
        {#each reviews as r (r.id)}
          <div class="review">
            <div class="review-head"><span>{r.chapter ?? '章节'}</span><button onclick={() => removeReview(r.id)}>删除</button></div>
            <textarea id="review-{r.id}" class="prose" bind:value={r.text} use:autosize={r.text} rows="1"></textarea>
          </div>
        {/each}
      {/if}
    </div>
  {/if}

  {#if view !== 'menu' && view !== 'world'}
    {#if error}<p class="error">{error}</p>{/if}
    <div class="actions">
      <button class="back" onclick={() => (view = 'menu')}>返回</button>
      {#if view !== 'export'}
        <button
          class="save"
          disabled={saving}
          onclick={view === 'settings'
            ? saveSettings
            : view === 'state'
              ? saveStateDraft
              : view === 'branches'
                ? saveBranches
                : saveMemoryDraft}
        >
          {saving ? '正在保存……' : '保存'}
        </button>
      {/if}
    </div>
  {/if}
</Sheet>

<style>
  .warn span {
    color: var(--danger);
    font-size: 14px;
  }
  .warn em {
    color: var(--accent) !important;
  }
  .panel {
    display: grid;
    gap: 8px;
    padding-top: 12px;
    max-height: 58vh;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
  }
  .label {
    margin: 6px 0 0;
    font-size: 12px;
    letter-spacing: 0.08em;
    color: var(--mute);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .chip {
    padding: 6px 13px;
    border-radius: 16px;
    border: 1px solid var(--line);
    font-size: 14px;
  }
  .hint {
    margin: 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--mute);
  }
  .chip.on {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
  }
  input,
  textarea {
    width: 100%;
    font: 15px/1.7 var(--sans);
    color: var(--ink);
    background: var(--field);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 7px 10px;
    outline: none;
    resize: none;
  }
  textarea.prose {
    font: 15px/1.9 var(--serif);
  }
  ::placeholder {
    color: var(--mute);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .pair label {
    display: grid;
    gap: 4px;
  }
  .item {
    display: flex;
    gap: 6px;
    align-items: flex-start;
  }
  .item button {
    flex: none;
    width: 30px;
    height: 34px;
    font-size: 18px;
    color: var(--mute);
  }
  .add {
    justify-self: start;
    font-size: 13px;
    color: var(--accent);
    padding: 2px 0 6px;
  }
  .branch {
    display: grid;
    gap: 4px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 12px;
  }
  .branch.current {
    border-color: var(--accent);
  }
  .branch input {
    border: 0;
    padding: 0;
    background: transparent;
    font: 600 16px/1.6 var(--serif);
  }
  .meta {
    margin: 0;
    font-size: 12px;
    color: var(--mute);
  }
  .branch-actions {
    display: flex;
    gap: 16px;
    font-size: 13px;
  }
  .branch-actions button {
    color: var(--accent);
  }
  .branch-actions .danger {
    color: var(--danger);
  }
  .review {
    display: grid;
    gap: 4px;
  }
  .review-head {
    display: flex;
    justify-content: space-between;
    font-size: 13px;
  }
  .review-head button {
    font-size: 12px;
    color: var(--danger);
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
