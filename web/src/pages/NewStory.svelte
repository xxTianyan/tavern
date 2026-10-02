<script lang="ts">
  import type { Pov, StoryCharacter } from '../../../shared/types.ts';
  import * as api from '../lib/api.ts';
  import { go } from '../lib/router.svelte.ts';

  let title = $state('');
  let background = $state('');
  let protagonist = $state('');
  let characters = $state<StoryCharacter[]>([{ name: '', card: '' }]);
  let style = $state('');
  let pov = $state<Pov>('second');
  let opening = $state('');
  let error = $state('');
  let saving = $state(false);

  const povs: { key: Pov; label: string; example: string }[] = [
    { key: 'second', label: '第二人称', example: '你推开门' },
    { key: 'first', label: '第一人称', example: '我推开门' },
    { key: 'third', label: '第三人称', example: '林叙推开门' },
  ];

  async function create(e: SubmitEvent) {
    e.preventDefault();
    if (!title.trim()) {
      error = '给故事起个名字';
      return;
    }
    saving = true;
    try {
      const { id } = await api.createStory({
        title,
        background,
        protagonist,
        characters: characters.filter((c) => c.name.trim()),
        style,
        pov,
        opening,
      });
      go(`/story/${id}`, true);
    } catch (err) {
      error = (err as Error).message;
      saving = false;
    }
  }
</script>

<main>
  <nav class="bar">
    <button aria-label="返回" onclick={() => go('/')}>‹</button>
    <span>新建故事</span>
    <span class="spacer"></span>
  </nav>

  <form class="scroll" onsubmit={create} novalidate>
    <label>
      <span>故事名称</span>
      <input id="new-title" bind:value={title} placeholder="雾港" oninput={() => (error = '')} />
    </label>
    {#if error}<p class="error">{error}</p>{/if}

    <label>
      <span>背景</span>
      <textarea id="new-background" bind:value={background} rows="4" placeholder="故事发生在哪里，是什么样的世界，主角在追寻什么"></textarea>
    </label>

    <label>
      <span>你是谁</span>
      <textarea id="new-protagonist" bind:value={protagonist} rows="2" placeholder="二十六岁，报馆校对员，心思缜密，不擅长说谎"></textarea>
    </label>

    <fieldset>
      <legend>出场角色</legend>
      {#each characters as c, i}
        <div class="char">
          <input id="new-char-name-{i}" bind:value={c.name} placeholder="名字" />
          <textarea id="new-char-card-{i}" bind:value={c.card} rows="3" placeholder="年龄、身份、性格、说话方式、和你的关系"></textarea>
          {#if characters.length > 1}
            <button type="button" class="link" onclick={() => characters.splice(i, 1)}>移除</button>
          {/if}
        </div>
      {/each}
      {#if characters.length < 3}
        <button type="button" class="add" onclick={() => characters.push({ name: '', card: '' })}>＋ 再加一个角色</button>
      {/if}
    </fieldset>

    <label>
      <span>写作风格</span>
      <textarea id="new-style" bind:value={style} rows="2" placeholder="文艺、悬疑。克制，留白，对白简短"></textarea>
    </label>

    <fieldset>
      <legend>视角</legend>
      <div class="povs">
        {#each povs as p}
          <button type="button" class="pov" class:on={pov === p.key} onclick={() => (pov = p.key)}>
            <b>{p.label}</b><span>{p.example}</span>
          </button>
        {/each}
      </div>
    </fieldset>

    <label>
      <span>开场场景</span>
      <textarea id="new-opening" bind:value={opening} rows="2" placeholder="雨夜，旧港区码头。留空则由 AI 决定"></textarea>
    </label>

    <button class="submit" type="submit" disabled={saving}>{saving ? '正在创建……' : '创建故事'}</button>
  </form>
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
    padding: 12px 20px calc(32px + env(safe-area-inset-bottom, 0px));
    display: grid;
    gap: 20px;
    align-content: start;
    max-width: 600px;
    width: 100%;
    margin: 0 auto;
  }
  label,
  fieldset {
    display: grid;
    gap: 8px;
    border: 0;
    padding: 0;
    margin: 0;
    min-width: 0;
  }
  label > span,
  legend {
    font-size: 13px;
    color: var(--mute);
    padding: 0;
    margin-bottom: 8px;
  }
  input,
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
  .char {
    display: grid;
    gap: 8px;
    padding-bottom: 12px;
  }
  .char + .char {
    padding-top: 12px;
    border-top: 1px dashed var(--line);
  }
  .link {
    justify-self: end;
    font-size: 13px;
    color: var(--danger);
  }
  .add {
    padding: 10px;
    border: 1px dashed var(--accent-line);
    border-radius: 12px;
    color: var(--accent);
    font-size: 14px;
  }
  .povs {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
  }
  .pov {
    display: grid;
    gap: 2px;
    padding: 10px 6px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--field);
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
  .error {
    margin: -12px 0 0;
    font-size: 13px;
    color: var(--danger);
  }
  .submit {
    margin-top: 4px;
    padding: 13px;
    border-radius: 24px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 16px;
  }
  .submit:disabled {
    opacity: 0.6;
  }
</style>
