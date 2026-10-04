<script lang="ts">
  import { onMount } from 'svelte';
  import type { Character, CharacterKind, Pov, Style } from '../../../shared/types.ts';
  import { greetingText } from '../../../shared/stcard.ts';
  import * as api from '../lib/api.ts';
  import { go } from '../lib/router.svelte.ts';
  import { draft } from '../lib/draft.svelte.ts';
  import { autostart, resetStoryDraft, saveStoryDraft, storyDraft } from '../lib/storyDraft.svelte.ts';
  import { readCardFile, readWorldBookFile } from '../lib/files.ts';
  import { firstLines } from '../lib/styleText.ts';
  import Avatar from '../components/Avatar.svelte';

  const STEPS = 5;
  const MAX_CHARACTERS = 3;
  const d = storyDraft.value;

  let library = $state<Character[]>([]);
  let styles = $state<Style[]>([]);
  let error = $state('');
  let creating = $state(false);
  let fileInput: HTMLInputElement;

  onMount(async () => {
    try {
      [library, styles] = await Promise.all([api.listCharacters(), api.listStyles()]);
    } catch {
      error = '连不上服务器，请确认电脑上的服务已经启动';
    }
    // Coming back after creating a character for this story: select it.
    const made = draft.created;
    draft.created = null;
    if (made) {
      if (made.kind === 'persona') d.protagonistId = made.id;
      else if (!d.characterIds.includes(made.id) && d.characterIds.length < MAX_CHARACTERS) d.characterIds.push(made.id);
    }
    // Or after making a style.
    const style = draft.createdStyle;
    draft.createdStyle = null;
    if (style) pickStyle(style);
  });

  $effect(() => {
    JSON.stringify(d);
    saveStoryDraft();
  });

  const personas = $derived(library.filter((c) => c.kind === 'persona'));
  const characters = $derived(library.filter((c) => c.kind === 'character'));
  const persona = $derived(personas.find((p) => p.id === d.protagonistId) ?? null);
  const chosen = $derived(d.characterIds.map((id) => characters.find((c) => c.id === id)).filter((c) => !!c));

  // The one chosen character's greeting, as it would open the story ('' when unusable).
  const greeting = $derived.by(() => {
    if (chosen.length !== 1) return '';
    const user = d.pov === 'second' ? '你' : d.pov === 'first' ? '我' : (persona?.name ?? '主角');
    return greetingText(chosen[0].firstMessage, chosen[0].name, user);
  });
  const greets = $derived(!!greeting && d.useGreeting && !d.opening.trim());

  // Who is there when the story opens: by default the first character. Opening with a card's
  // greeting brings that character on stage.
  const openingIds = $derived.by(() => {
    if (greets) return chosen.map((c) => c.id);
    if (d.openingIds === null) return chosen.slice(0, 1).map((c) => c.id);
    return d.openingIds.filter((id) => d.characterIds.includes(id));
  });
  const castSummary = $derived.by(() => {
    if (chosen.length === 0) return '只有你';
    const now = chosen.filter((c) => openingIds.includes(c.id)).map((c) => c.name);
    const later = chosen.filter((c) => !openingIds.includes(c.id)).map((c) => c.name);
    return [`开场：${now.join('、') || '只有你'}`, later.length > 0 && `稍后登场：${later.join('、')}`].filter(Boolean).join('；');
  });

  function toggleOpening(id: number) {
    d.openingIds = openingIds.includes(id) ? openingIds.filter((x) => x !== id) : [...openingIds, id];
  }

  const titles = ['这是一个什么故事？', '你是谁？', '谁会出场？', '用什么笔调？', '从哪里开始？'];
  const povs: { key: Pov; label: string; example: string }[] = [
    { key: 'second', label: '第二人称', example: '你推开门' },
    { key: 'first', label: '第一人称', example: '我推开门' },
    { key: 'third', label: '第三人称', example: '林叙推开门' },
  ];

  function check(step: number): string {
    if (step === 1 && !d.title.trim()) return '给故事起个名字';
    return '';
  }

  const style = $derived(styles.find((s) => s.id === d.styleId) ?? null);

  // Picking a style switches to the point of view it suggests.
  function pickStyle(s: Style) {
    error = '';
    d.styleId = s.id;
    d.pov = s.pov;
  }

  function makeStyle(how: 'ai' | 'paste') {
    draft.returnTo = '/new';
    go(how === 'ai' ? '/styles/new/ai' : '/styles/new');
  }

  function next() {
    error = check(d.step);
    if (error) return;
    if (d.step < STEPS) d.step++;
    else create();
  }

  function back() {
    error = '';
    if (d.step > 1) d.step--;
    else go('/');
  }

  function toggleCharacter(id: number) {
    error = '';
    const i = d.characterIds.indexOf(id);
    if (i >= 0) d.characterIds.splice(i, 1);
    else if (d.characterIds.length < MAX_CHARACTERS) d.characterIds.push(id);
    else error = `最多选 ${MAX_CHARACTERS} 个角色`;
  }

  // Leaves to make a character, then comes back here with it selected.
  function makeCharacter(kind: CharacterKind, how: 'write' | 'generate') {
    draft.value = null;
    draft.returnTo = '/new';
    go(how === 'write' ? `/characters/new/${kind}` : `/characters/generate/${kind}`);
  }

  async function importCard(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    (e.currentTarget as HTMLInputElement).value = '';
    if (!file) return;
    try {
      draft.value = await readCardFile(file, 'character');
      draft.returnTo = '/new';
      go('/characters/new/character');
    } catch (err) {
      error = (err as Error).message;
    }
  }

  let worldInput: HTMLInputElement;
  async function pickWorld(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    worldInput.value = '';
    if (!file) return;
    error = '';
    try {
      d.world = await readWorldBookFile(file);
    } catch (err) {
      error = (err as Error).message;
    }
  }

  async function create() {
    creating = true;
    error = '';
    try {
      const { id } = await api.createStory({
        title: d.title,
        background: d.background,
        protagonistId: d.protagonistId,
        protagonist: d.protagonist,
        characterIds: d.characterIds,
        openingIds,
        styleId: d.styleId ?? 0,
        pov: d.pov,
        opening: d.opening,
        world: d.world?.entries ?? [],
        useGreeting: d.useGreeting,
      });
      resetStoryDraft();
      autostart.storyId = id;
      go(`/story/${id}`, true);
    } catch (err) {
      error = (err as Error).message;
      creating = false;
    }
  }

</script>

<main>
  <nav class="bar">
    <button aria-label={d.step > 1 ? '上一步' : '返回故事库'} onclick={back}>‹</button>
    <span>新建故事 · {d.step} / {STEPS}</span>
    <span class="spacer"></span>
  </nav>

  <div class="scroll">
    <div class="steps" aria-hidden="true">
      {#each { length: STEPS } as _, i}<i class:on={i < d.step}></i>{/each}
    </div>
    <h1>{titles[d.step - 1]}</h1>

    {#if d.step === 1}
      <label>
        <span>故事名称</span>
        <input id="story-title" bind:value={d.title} placeholder="雾港" oninput={() => (error = '')} />
      </label>
      <label>
        <span>背景</span>
        <textarea id="story-background" bind:value={d.background} rows="6" placeholder="故事发生在哪里，是什么样的世界，主角在追寻什么"></textarea>
      </label>
      {#if d.world}
        <div class="world">
          <span>世界书：{d.world.name || '未命名'} · {d.world.entries.length} 条</span>
          <button onclick={() => (d.world = null)}>移除</button>
        </div>
      {:else}
        <div class="ghosts"><button onclick={() => worldInput.click()}>＋ 导入世界书（可选）</button></div>
        <p class="hint">SillyTavern 的世界书，或者带世界书的角色卡。之后也可以在故事的 ⋯ 菜单里添加。</p>
      {/if}
      <input bind:this={worldInput} type="file" accept=".json,.png,application/json,image/png" hidden onchange={pickWorld} />
    {:else if d.step === 2}
      <p class="lead">选一个"我的身份"，也可以简单写一句。</p>
      <div class="picks">
        {#each personas as p (p.id)}
          <button class="pick" class:on={d.protagonistId === p.id} onclick={() => (d.protagonistId = d.protagonistId === p.id ? null : p.id)}>
            <Avatar name={p.name} color={p.color} url={p.avatarUrl} size={40} />
            <span class="who"><b>{p.name}</b><small>{p.summary || p.age}</small></span>
            <span class="ck" aria-hidden="true">{d.protagonistId === p.id ? '✓' : ''}</span>
          </button>
        {/each}
      </div>
      <div class="ghosts">
        <button onclick={() => makeCharacter('persona', 'write')}>＋ 新建身份</button>
        <button onclick={() => makeCharacter('persona', 'generate')}>一句话生成</button>
      </div>
      {#if !persona}
        <label>
          <span>或者简单写一句</span>
          <textarea id="story-protagonist" bind:value={d.protagonist} rows="2" placeholder="二十六岁，报馆校对员，心思缜密，不擅长说谎"></textarea>
        </label>
      {/if}
    {:else if d.step === 3}
      <p class="lead">最多选 3 个，也可以一个都不选，只有你自己。{persona ? `你扮演的是${persona.name}。` : ''}</p>
      <div class="picks">
        {#each characters as c (c.id)}
          {@const on = d.characterIds.includes(c.id)}
          <button class="pick" class:on onclick={() => toggleCharacter(c.id)}>
            <Avatar name={c.name} color={c.color} url={c.avatarUrl} size={40} />
            <span class="who"><b>{c.name}</b><small>{c.summary || c.personality}</small></span>
            <span class="ck" aria-hidden="true">{on ? '✓' : ''}</span>
          </button>
        {:else}
          <p class="empty">角色库还是空的。可以直接下一步，也可以先新建或导入一个角色。</p>
        {/each}
      </div>
      <div class="ghosts">
        <button onclick={() => makeCharacter('character', 'write')}>＋ 新建</button>
        <button onclick={() => fileInput.click()}>导入角色卡</button>
        <button onclick={() => makeCharacter('character', 'generate')}>一句话生成</button>
      </div>
    {:else if d.step === 4}
      <p class="lead">AI 会照着文风里的范文来写。也可以不选，让 AI 自由发挥。写到一半可以在故事设置里换。</p>
      <div class="picks">
        <button class="pick" class:on={d.styleId === null} onclick={() => (d.styleId = null)}>
          <span class="who">
            <b>不用文风</b>
            <small>AI 用自己的写法</small>
          </span>
          <span class="ck" aria-hidden="true">{d.styleId === null ? '✓' : ''}</span>
        </button>
        {#each styles as s (s.id)}
          {@const on = d.styleId === s.id}
          <button class="pick style" class:on onclick={() => pickStyle(s)}>
            <span class="who">
              <b>{s.name}</b>
              <small>{s.tone}</small>
              <span class="sample">{firstLines(s.sample, 2)}</span>
            </span>
            <span class="ck" aria-hidden="true">{on ? '✓' : ''}</span>
          </button>
        {/each}
      </div>
      <div class="ghosts">
        <button onclick={() => makeStyle('ai')}>让 AI 写</button>
        <button onclick={() => makeStyle('paste')}>＋ 粘贴范文</button>
      </div>
      <section class="group">
        <h2>视角</h2>
        <div class="povs">
          {#each povs as p}
            <button class="pov" class:on={d.pov === p.key} onclick={() => (d.pov = p.key)}>
              <b>{p.label}</b><span>{p.key === 'third' && persona ? `${persona.name}推开门` : p.example}</span>
            </button>
          {/each}
        </div>
      </section>
    {:else}
      <label>
        <span>开场场景</span>
        <textarea
          id="story-opening"
          bind:value={d.opening}
          rows="3"
          placeholder={greets ? `留空则用${chosen[0].name}的开场白开场` : '雨夜，旧港区码头。留空则自动安排'}
        ></textarea>
      </label>
      {#if greeting && !d.opening.trim()}
        <label class="check">
          <input type="checkbox" bind:checked={d.useGreeting} />
          <span>用{chosen[0].name}角色卡里的开场白开场</span>
        </label>
        {#if d.useGreeting}<p class="greeting">{greeting.slice(0, 120)}{greeting.length > 120 ? '……' : ''}</p>{/if}
      {/if}
      {#if chosen.length > 0}
        <section class="group">
          <h2>开场出场的角色</h2>
          <div class="chips">
            {#each chosen as c (c.id)}
              <button class="chip" class:on={openingIds.includes(c.id)} disabled={greets} onclick={() => toggleOpening(c.id)}>{c.name}</button>
            {/each}
          </div>
          <p class="hint">
            {greets ? `用开场白开场时，${chosen[0].name}会在开场出场。` : '可以一个都不选，开场只有你。没选的角色之后随剧情登场。'}
          </p>
        </section>
      {/if}
      <dl class="review">
        <dt>故事</dt><dd>{d.title}</dd>
        <dt>你</dt><dd>{persona?.name ?? (d.protagonist.trim() || '未设定')}</dd>
        <dt>出场</dt><dd>{castSummary}</dd>
        <dt>文风</dt><dd>{style?.name ?? '不用文风'}</dd>
        <dt>视角</dt><dd>{povs.find((p) => p.key === d.pov)?.label}</dd>
        <dt>开场</dt><dd>{d.opening.trim() || (greets ? `${chosen[0].name}的开场白` : '由 AI 安排')}</dd>
      </dl>
    {/if}

    {#if error}<p class="error">{error}</p>{/if}
  </div>

  <div class="dock">
    <button class="prev" onclick={back}>{d.step > 1 ? '上一步' : '取消'}</button>
    <button class="next" onclick={next} disabled={creating}>
      {#if d.step < STEPS}下一步{:else if creating}正在准备第一章……{:else}开始写{/if}
    </button>
  </div>
</main>

<input bind:this={fileInput} type="file" accept=".png,.json,image/png,application/json" hidden onchange={importCard} />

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
    font-size: 13px;
    color: var(--mute);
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
    padding: 8px 20px 32px;
    display: grid;
    gap: 18px;
    align-content: start;
    max-width: 600px;
    width: 100%;
    margin: 0 auto;
  }
  .steps {
    display: flex;
    gap: 6px;
  }
  .steps i {
    flex: 1;
    height: 3px;
    border-radius: 3px;
    background: var(--line);
    transition: background 0.3s;
  }
  .steps i.on {
    background: var(--accent);
  }
  h1 {
    margin: 6px 0 0;
    font-family: var(--serif);
    font-size: 24px;
    font-weight: 600;
    letter-spacing: 0.04em;
  }
  h2 {
    margin: 0;
    font-size: 13px;
    font-weight: 400;
    color: var(--mute);
  }
  .lead {
    margin: -6px 0 0;
    font-size: 13px;
    color: var(--mute);
  }
  label {
    display: grid;
    gap: 6px;
  }
  label > span {
    font-size: 13px;
    color: var(--mute);
  }
  input:not([type='checkbox']),
  textarea {
    width: 100%;
    font: 16px/1.6 var(--sans);
    color: var(--ink);
    background: var(--field);
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 10px 12px;
    outline: none;
    resize: vertical;
  }
  input:focus,
  textarea:focus {
    border-color: var(--accent-line);
  }
  ::placeholder {
    color: var(--mute);
  }
  .picks {
    display: grid;
    gap: 10px;
  }
  .pick {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--sheet);
    text-align: left;
  }
  .pick.on {
    border-color: var(--accent);
    box-shadow: inset 0 0 0 1px var(--accent);
  }
  .who {
    flex: 1;
    min-width: 0;
    display: grid;
  }
  .who b {
    font-family: var(--serif);
    font-size: 15px;
    font-weight: 600;
  }
  .who small {
    font-size: 12px;
    color: var(--mute);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .style {
    align-items: flex-start;
  }
  .sample {
    margin-top: 4px;
    font: 13px/1.7 var(--serif);
    color: var(--ink);
    opacity: 0.75;
    white-space: pre-line;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .ck {
    flex: none;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    border: 1.5px solid var(--line);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
  }
  .pick.on .ck {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
  }
  .ghosts {
    display: flex;
    gap: 8px;
  }
  .ghosts button {
    flex: 1;
    padding: 10px 4px;
    border: 1px dashed var(--accent-line);
    border-radius: 12px;
    color: var(--accent);
    font-size: 13px;
  }
  .check {
    display: flex;
    flex-direction: row;
    gap: 8px;
    align-items: flex-start;
    font-size: 14px;
  }
  .check input {
    flex: none;
    margin: 3px 0 0;
    accent-color: var(--accent);
  }
  .check span {
    font-size: 14px;
    color: var(--ink);
  }
  .greeting {
    margin: 0;
    padding: 10px 12px;
    border-left: 2px solid var(--accent-line);
    font: 14px/1.8 var(--serif);
    color: var(--mute);
    white-space: pre-line;
  }
  .world {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 12px;
    font-size: 14px;
  }
  .world button {
    flex: none;
    color: var(--accent);
    font-size: 13px;
  }
  .empty {
    margin: 0;
    padding: 16px 0;
    text-align: center;
    color: var(--mute);
    font-size: 14px;
  }
  .group {
    display: grid;
    gap: 10px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .chip {
    padding: 7px 14px;
    border-radius: 18px;
    border: 1px solid var(--line);
    background: var(--sheet);
    font-size: 14px;
  }
  .chip.on {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
  }
  .chip:disabled {
    opacity: 0.7;
  }
  .hint {
    margin: 0;
    font-size: 12px;
    color: var(--mute);
  }
  .povs {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
  }
  .pov {
    display: grid;
    gap: 2px;
    padding: 10px 4px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--sheet);
    text-align: center;
  }
  .pov b {
    font-size: 14px;
    font-weight: 600;
  }
  .pov span {
    font-size: 12px;
    color: var(--mute);
    font-family: var(--serif);
  }
  .pov.on {
    border-color: var(--accent);
    box-shadow: inset 0 0 0 1px var(--accent);
  }
  .review {
    margin: 0;
    display: grid;
    grid-template-columns: 3em 1fr;
    gap: 10px 12px;
    padding: 16px;
    border-radius: 14px;
    background: var(--highlight);
    font-size: 14px;
  }
  .review dt {
    color: var(--mute);
  }
  .review dd {
    margin: 0;
    font-family: var(--serif);
    min-width: 0;
  }
  .error {
    margin: 0;
    font-size: 13px;
    color: var(--danger);
  }
  .dock {
    display: flex;
    gap: 10px;
    padding: 10px 16px calc(12px + env(safe-area-inset-bottom, 0px));
    border-top: 1px solid var(--line);
  }
  .prev {
    flex: 1;
    padding: 11px;
    border-radius: 22px;
    border: 1px solid var(--line);
    font-size: 15px;
  }
  .next {
    flex: 2;
    padding: 11px;
    border-radius: 22px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 15px;
  }
  .next:disabled {
    opacity: 0.7;
  }
</style>
