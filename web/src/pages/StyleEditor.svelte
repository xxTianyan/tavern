<script lang="ts">
  import { onMount } from 'svelte';
  import type { Pov, StyleFields } from '../../../shared/types.ts';
  import * as api from '../lib/api.ts';
  import { go } from '../lib/router.svelte.ts';
  import { draft } from '../lib/draft.svelte.ts';
  import { autosize } from '../lib/autosize.ts';

  let { id = null, ai = false }: { id?: number | null; ai?: boolean } = $props();

  let fields = $state<StyleFields>({ name: '', tone: '', sample: '', rules: '', pov: 'first' });
  let builtin = $state(false);
  let loaded = $state(false);
  let idea = $state('');
  let drafting = $state(false);
  let describing = $state(false);
  let saving = $state(false);
  let confirmDelete = $state(false);
  let error = $state('');

  onMount(async () => {
    if (id) {
      try {
        const s = await api.getStyle(id);
        fields = { name: s.name, tone: s.tone, sample: s.sample, rules: s.rules, pov: s.pov };
        builtin = s.builtin;
      } catch {
        go('/styles', true);
        return;
      }
    }
    loaded = true;
  });

  const povs: { key: Pov; label: string }[] = [
    { key: 'first', label: '第一人称' },
    { key: 'second', label: '第二人称' },
    { key: 'third', label: '第三人称' },
  ];

  // Common openings for the 基调 line, to pick and then adjust.
  const tones = [
    '完全写实，日常生活，没有超自然的东西。',
    '现实世界，偶尔有说不清的怪事，但始终不点破。',
    '奇幻世界：魔法和怪物真实存在，按这个世界自己的规则运作。',
    '修仙世界：有灵气、修炼和境界，超自然的部分按境界规则来。',
    '科幻：近未来，科技按设定运作，没有魔法和鬼神。',
  ];

  const length = $derived(fields.sample.replace(/\s/g, '').length);

  async function write() {
    if (!idea.trim()) {
      error = '先用一句话描述想要的文风';
      return;
    }
    drafting = true;
    error = '';
    try {
      const d = await api.draftStyle(idea, fields.pov);
      fields.tone = d.tone;
      fields.rules = d.rules;
      fields.sample = d.sample;
      if (!fields.name.trim()) fields.name = idea.trim().split(/[，。,.：:；;]/)[0].slice(0, 12);
    } catch (err) {
      error = (err as Error).message;
    } finally {
      drafting = false;
    }
  }

  // Fills in the rules (and the tone, if empty) from the sample.
  async function describe() {
    if (!fields.sample.trim()) {
      error = '先填一段范文';
      return;
    }
    describing = true;
    error = '';
    try {
      const d = await api.describeStyle(fields.sample);
      fields.rules = d.rules;
      if (!fields.tone.trim()) fields.tone = d.tone;
    } catch (err) {
      error = (err as Error).message;
    } finally {
      describing = false;
    }
  }

  function backToList() {
    const back = draft.returnTo;
    draft.returnTo = null;
    go(back ?? '/styles');
  }

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (!fields.name.trim()) {
      error = '给文风起个名字';
      return;
    }
    if (!fields.sample.trim()) {
      error = '写一段范文，AI 主要照着它写';
      return;
    }
    saving = true;
    error = '';
    try {
      const f = $state.snapshot(fields);
      const saved = id ? await api.updateStyle(id, f) : await api.createStyle(f);
      if (draft.returnTo) draft.createdStyle = saved;
      backToList();
    } catch (err) {
      error = (err as Error).message;
      saving = false;
    }
  }

  async function remove() {
    if (!id) return;
    try {
      await api.deleteStyle(id);
      backToList();
    } catch (err) {
      error = (err as Error).message;
    }
  }
</script>

<main>
  <nav class="bar">
    <button type="button" aria-label="返回" onclick={backToList}>‹</button>
    <span>{id ? '编辑文风' : '新文风'}</span>
    <span class="spacer"></span>
  </nav>

  {#if loaded}
    <form class="scroll" onsubmit={save} novalidate>
      {#if ai && !id}
        <div class="ask">
          <p>用一句话描述想要的文风。AI 先写出具体的要求，再照着写一段范文，大约要半分钟。写出来的是草稿，看过、改过再保存。</p>
          <textarea
            id="style-idea"
            bind:value={idea}
            use:autosize={idea}
            rows="2"
            placeholder="武侠，像古龙那样：短句，留白，对白有机锋"
          ></textarea>
          <button type="button" onclick={write} disabled={drafting}>
            {drafting ? '正在写……' : fields.sample ? '重写一份' : '写一个'}
          </button>
        </div>
      {/if}

      {#if builtin}<p class="note">这是内置文风，可以直接修改，也可以在文风库里长按复制一份再改。</p>{/if}

      <input class="name" id="style-name" bind:value={fields.name} placeholder="名称，例如：都市·留白" aria-label="名称" />

      <label class="field">
        <span>基调</span>
        <textarea id="style-tone" bind:value={fields.tone} rows="1" use:autosize={fields.tone} placeholder="一句话：这个世界是什么样的，有没有超自然的东西"></textarea>
      </label>
      {#if !fields.tone.trim()}
        <div class="chips">
          {#each tones as t}
            <button type="button" class="chip" onclick={() => (fields.tone = t)}>{t.split(/[，：。]/)[0]}</button>
          {/each}
        </div>
      {/if}

      <label class="field">
        <span>范文 <small>{length} 字{length > 0 && (length < 200 || length > 900) ? ' · 300～700 字最合适' : ''}</small></span>
        <textarea
          id="style-sample"
          class="sample"
          bind:value={fields.sample}
          rows="6"
          use:autosize={fields.sample}
          placeholder="粘贴一段喜欢的文字。AI 会学它的句子长短、节奏、用词和对白。只写一两个场面就好；范文里醒目的人物和情节道具容易被照搬进故事。"
        ></textarea>
      </label>

      <div class="field">
        <span class="split">
          <label for="style-rules">补充要求</label>
          <button type="button" onclick={describe} disabled={describing}>{describing ? '正在总结……' : '根据范文总结'}</button>
        </span>
        <textarea
          id="style-rules"
          bind:value={fields.rules}
          rows="3"
          use:autosize={fields.rules}
          placeholder={'一行一条，越具体越好，例如：\n- 句子短，几乎不用比喻\n- 对白少而短，话里有话'}
        ></textarea>
      </div>

      <div class="field">
        <span>推荐视角</span>
        <div class="chips">
          {#each povs as p}
            <button type="button" class="chip" class:on={fields.pov === p.key} onclick={() => (fields.pov = p.key)}>{p.label}</button>
          {/each}
        </div>
        <p class="hint">新建故事选这个文风时，视角会自动切过去，之后还可以改。</p>
      </div>

      {#if error}<p class="error">{error}</p>{/if}
      <button class="submit" type="submit" disabled={saving || drafting}>{saving ? '正在保存……' : '保存'}</button>
      {#if id}<p class="hint">已经在用这个文风的故事不受影响；想让故事用上新的版本，在故事设置里重新选一次。</p>{/if}

      {#if id}
        {#if confirmDelete}
          <div class="confirm">
            <p>删除「{fields.name}」？已经在用它的故事不受影响。</p>
            <div class="buttons">
              <button type="button" onclick={() => (confirmDelete = false)}>取消</button>
              <button type="button" class="danger" onclick={remove}>删除</button>
            </div>
          </div>
        {:else}
          <button type="button" class="delete" onclick={() => (confirmDelete = true)}>删除这个文风</button>
        {/if}
      {/if}
    </form>
  {/if}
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
    display: grid;
    gap: 18px;
    align-content: start;
    max-width: 600px;
    width: 100%;
    margin: 0 auto;
  }
  /* Fields read like a page of text: no boxes, they grow with their content. */
  input,
  textarea {
    width: 100%;
    color: var(--ink);
    background: transparent;
    border: 0;
    border-radius: 0;
    padding: 2px 0;
    outline: none;
    resize: none;
    font: 16px/1.85 var(--serif);
  }
  input:focus,
  textarea:focus {
    background: var(--highlight);
    box-shadow: 0 0 0 6px var(--highlight);
    border-radius: 2px;
  }
  ::placeholder {
    color: var(--mute);
    opacity: 0.7;
  }
  .name {
    font-size: 24px;
    font-weight: 600;
    line-height: 1.4;
  }
  .field {
    display: grid;
    gap: 6px;
    min-width: 0;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--line);
  }
  .field > span {
    font-size: 12px;
    letter-spacing: 0.1em;
    color: var(--mute);
  }
  .field small {
    letter-spacing: 0;
    margin-left: 6px;
  }
  .split {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .split button {
    font-size: 13px;
    letter-spacing: 0;
    color: var(--accent);
  }
  .sample {
    font-size: 15px;
    line-height: 1.9;
  }
  .ask {
    display: grid;
    gap: 10px;
    padding: 14px;
    border-radius: 14px;
    background: var(--highlight);
  }
  .ask p {
    margin: 0;
    font-size: 13px;
    line-height: 1.7;
    color: var(--mute);
  }
  .ask textarea:focus {
    background: var(--sheet);
    box-shadow: 0 0 0 6px var(--sheet);
  }
  .ask button {
    justify-self: start;
    padding: 8px 18px;
    border-radius: 18px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 14px;
  }
  .ask button:disabled,
  .split button:disabled {
    opacity: 0.6;
  }
  .note {
    margin: 0;
    font-size: 13px;
    line-height: 1.7;
    color: var(--accent);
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
    background: var(--sheet);
    font-size: 13px;
  }
  .chip.on {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
  }
  .hint {
    margin: 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--mute);
  }
  .error {
    margin: 0;
    font-size: 13px;
    color: var(--danger);
  }
  .submit {
    padding: 13px;
    border-radius: 24px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 16px;
  }
  .submit:disabled {
    opacity: 0.6;
  }
  .delete {
    font-size: 14px;
    color: var(--danger);
  }
  .confirm {
    font-size: 14px;
  }
  .confirm p {
    margin: 0 0 10px;
  }
  .confirm .buttons {
    display: flex;
    gap: 10px;
  }
  .confirm .buttons button {
    flex: 1;
    padding: 10px;
    border-radius: 12px;
    border: 1px solid var(--line);
  }
  .confirm .danger {
    color: var(--danger);
    border-color: var(--danger) !important;
  }
</style>
