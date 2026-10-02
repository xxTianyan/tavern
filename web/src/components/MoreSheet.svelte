<script lang="ts">
  import type { ModelStatus, StoryDetail } from '../../../shared/types.ts';
  import { chineseNumber } from '../../../shared/numerals.ts';
  import Sheet from './Sheet.svelte';

  let { story, status, onclose, onclear }: {
    story: StoryDetail;
    status: ModelStatus | null;
    onclose: () => void;
    onclear: () => void;
  } = $props();

  let confirming = $state(false);
  const chapter = $derived(story.chapters[story.chapters.length - 1]);
</script>

<Sheet {onclose} label="更多">
  <div class="head">
    <h2>第{chineseNumber(chapter.no)}章 · {chapter.name}</h2>
    <p>{chapter.scene} · 已写 {story.beats.length} 段</p>
  </div>
  <div class="row"><span>登场角色</span><em>{story.characters.map((c) => c.name).join('、') || '无'}</em></div>
  <div class="row"><span>模型</span>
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
</Sheet>

<style>
  .muted span {
    color: var(--mute);
  }
</style>
