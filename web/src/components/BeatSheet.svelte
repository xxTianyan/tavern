<script lang="ts" module>
  export type BeatAction = 'regenerate' | 'edit' | 'delete' | 'branch' | 'extend';
  export type BeatMode = 'current' | 'new';
</script>

<script lang="ts">
  import type { Beat } from '../../../shared/types.ts';
  import Sheet from './Sheet.svelte';

  let { beat, later, onclose, onchoose }: {
    beat: Beat;
    // How many beats come after this one; 0 means it is the last.
    later: number;
    onclose: () => void;
    onchoose: (action: BeatAction, mode: BeatMode) => void;
  } = $props();

  let action = $state<BeatAction | null>(null);

  const titles: Record<Exclude<BeatAction, 'branch' | 'extend'>, string> = {
    regenerate: '重新生成这一段',
    edit: '编辑这一段',
    delete: '删除这一段之后的内容',
  };

  const currentText = $derived.by(() => {
    if (action === 'regenerate') {
      return later > 0 ? `旧版本会保留，可以左右切换。后面的 ${later} 段会被移除。` : '旧版本会保留，可以左右切换。';
    }
    if (action === 'edit') return '旧版本会保留，可以切换回来。后面的内容不变。';
    return `后面的 ${later} 段会被删除，不能恢复。`;
  });

  const newText = $derived.by(() => {
    if (action === 'regenerate') return '原故事不变。新故事从这一段分出来，在新故事里重新生成。';
    if (action === 'edit') return '原故事不变。新故事从这一段分出来，在新故事里修改。';
    return '原故事不变。新故事只保留到这一段为止。';
  });

  function pick(a: BeatAction) {
    if (a === 'branch') onchoose('branch', 'new');
    else if (a === 'extend') onchoose('extend', 'current');
    else action = a;
  }
</script>

<Sheet {onclose} label="段落操作">
  {#if !action}
    {#if beat.author === 'ai' && later === 0}
      <button class="row" onclick={() => pick('extend')}><span>接着写</span><em>在这一段后面续写</em></button>
    {/if}
    {#if beat.author === 'ai'}
      <button class="row" onclick={() => pick('regenerate')}><span>重新生成</span><em>换一种写法</em></button>
    {/if}
    <button class="row" onclick={() => pick('edit')}><span>编辑</span><em>自己改这一段</em></button>
    <button class="row" onclick={() => pick('branch')}><span>从这里分支</span><em>另开一个新故事</em></button>
    {#if later > 0}
      <button class="row danger" onclick={() => pick('delete')}><span>删除此后内容</span><em>回到这一段</em></button>
    {/if}
  {:else}
    <div class="head">
      <h2>{titles[action as keyof typeof titles]}</h2>
      <p>{later > 0 ? `后面还有 ${later} 段内容。要怎么处理？` : '要怎么处理？'}</p>
    </div>
    <div class="options">
      <button class="opt" class:warn={action === 'delete'} onclick={() => onchoose(action!, 'current')}>
        <b>在当前故事中{action === 'delete' ? '删除' : '修改'}</b>
        <span>{currentText}</span>
      </button>
      <button class="opt" onclick={() => onchoose(action!, 'new')}>
        <b>另存为新故事</b>
        <span>{newText}</span>
      </button>
    </div>
  {/if}
</Sheet>

<style>
  .options {
    display: grid;
    gap: 10px;
    padding-top: 12px;
  }
  .opt {
    display: grid;
    gap: 4px;
    padding: 14px 16px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--bg);
    text-align: left;
  }
  .opt:active {
    border-color: var(--accent);
  }
  .opt b {
    font-size: 15px;
    font-weight: 600;
  }
  .opt span {
    font-size: 13px;
    line-height: 1.6;
    color: var(--mute);
  }
  .opt.warn b {
    color: var(--danger);
  }
</style>
