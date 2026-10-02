<script lang="ts">
  import type { ModelStatus, Pov, StoryDetail } from '../../../shared/types.ts';
  import { chineseNumber } from '../../../shared/numerals.ts';
  import { STYLE_TAGS, styleTag } from '../../../shared/styles.ts';
  import * as api from '../lib/api.ts';
  import Sheet from './Sheet.svelte';

  let { story, status, onclose, onclear, onsaved }: {
    story: StoryDetail;
    status: ModelStatus | null;
    onclose: () => void;
    onclear: () => void;
    onsaved: (story: StoryDetail) => void;
  } = $props();

  let view = $state<'menu' | 'settings'>('menu');
  let confirming = $state(false);
  let title = $state('');
  let tags = $state<string[]>([]);
  let extra = $state('');
  let pov = $state<Pov>('second');
  let saving = $state(false);
  let error = $state('');

  const chapter = $derived(story.chapters[story.chapters.length - 1]);
  const povLabel: Record<Pov, string> = { second: '第二人称', first: '第一人称', third: '第三人称' };
  const tagLabels = $derived(story.styleTags.map((k) => styleTag(k)?.label).filter(Boolean).join('、'));

  function openSettings() {
    title = story.title;
    tags = [...story.styleTags];
    extra = story.style;
    pov = story.pov;
    error = '';
    view = 'settings';
  }

  function toggle(key: string) {
    tags = tags.includes(key) ? tags.filter((k) => k !== key) : [...tags, key];
  }

  async function save() {
    saving = true;
    try {
      const name = title.trim() || story.title;
      await api.updateStory(story.id, { title: name, styleTags: tags, style: extra, pov });
      onsaved({ ...story, title: name, styleTags: tags, style: extra, pov });
      view = 'menu';
    } catch (err) {
      error = (err as Error).message;
    } finally {
      saving = false;
    }
  }
</script>

<Sheet {onclose} label="更多">
  {#if view === 'menu'}
    <div class="head">
      <h2>第{chineseNumber(chapter.no)}章 · {chapter.name}</h2>
      <p>{chapter.scene} · 已写 {story.beats.length} 段</p>
    </div>
    <div class="row"><span>登场角色</span><em>{story.characters.map((c) => c.name).join('、') || '无'}</em></div>
    <button class="row" onclick={openSettings}>
      <span>故事设置</span><em>{tagLabels || '未选风格'} · {povLabel[story.pov]}</em>
    </button>
    <div class="row">
      <span>模型</span>
      <em>{#if !status}检查中……{:else if status.ok}本地模型 · 已连接{:else}本地模型 · 连不上{/if}</em>
    </div>
    <div class="row muted"><span>记忆、世界书、分支……</span><em>后续版本</em></div>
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
  {:else}
    <div class="head"><h2>故事设置</h2><p>修改后，从下一段开始生效。</p></div>
    <div class="settings">
      <p class="label">故事名称</p>
      <input id="settings-title" bind:value={title} />
      <p class="label">基调</p>
      <div class="chips">
        {#each STYLE_TAGS.filter((t) => t.group === 'tone') as t (t.key)}
          <button class="chip" class:on={tags.includes(t.key)} onclick={() => toggle(t.key)}>{t.label}</button>
        {/each}
      </div>
      <p class="label">成人向</p>
      <div class="chips">
        {#each STYLE_TAGS.filter((t) => t.group === 'adult') as t (t.key)}
          <button class="chip" class:on={tags.includes(t.key)} onclick={() => toggle(t.key)}>{t.label}</button>
        {/each}
      </div>
      <input id="settings-style" bind:value={extra} placeholder="补充一句风格要求（可选）" />
      <p class="label">视角</p>
      <div class="povs">
        {#each Object.entries(povLabel) as [key, label]}
          <button class="chip" class:on={pov === key} onclick={() => (pov = key as Pov)}>{label}</button>
        {/each}
      </div>
      {#if error}<p class="error">{error}</p>{/if}
      <div class="actions">
        <button class="cancel" onclick={() => (view = 'menu')}>返回</button>
        <button class="save" onclick={save} disabled={saving}>{saving ? '正在保存……' : '保存'}</button>
      </div>
    </div>
  {/if}
</Sheet>

<style>
  .muted span {
    color: var(--mute);
  }
  .settings {
    display: grid;
    gap: 10px;
    padding-top: 12px;
    max-height: 60vh;
    overflow-y: auto;
  }
  .label {
    margin: 4px 0 0;
    font-size: 13px;
    color: var(--mute);
  }
  .chips,
  .povs {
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
  .chip.on {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
  }
  input {
    width: 100%;
    font: 16px/1.5 var(--sans);
    color: var(--ink);
    background: var(--field);
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 9px 12px;
    outline: none;
  }
  .error {
    margin: 0;
    font-size: 13px;
    color: var(--danger);
  }
  .actions {
    display: flex;
    gap: 10px;
    padding-top: 6px;
  }
  .actions button {
    flex: 1;
    padding: 10px;
    border-radius: 20px;
    font-size: 15px;
  }
  .cancel {
    border: 1px solid var(--line);
  }
  .save {
    background: var(--accent);
    color: var(--on-accent);
  }
</style>
