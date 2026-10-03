<script lang="ts">
  let { value = $bindable(''), generating, empty, onsubmit, onstop, onimpersonate }: {
    value: string;
    generating: boolean;
    empty: boolean;
    onsubmit: () => void;
    onstop: () => void;
    // 替我写: the AI drafts the protagonist's move into the box (following what is typed, if anything).
    onimpersonate: () => void;
  } = $props();

  let field: HTMLTextAreaElement;
  const hasText = $derived(value.trim().length > 0);
  const label = $derived(generating ? '停止' : hasText ? '发送' : empty ? '开始' : '继续');
  const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

  function grow() {
    field.style.height = 'auto';
    field.style.height = `${Math.min(field.scrollHeight, 120)}px`;
    field.style.overflowY = field.scrollHeight > 120 ? 'auto' : 'hidden';
  }

  function act() {
    if (generating) onstop();
    else onsubmit();
  }

  function keydown(e: KeyboardEvent) {
    // On a computer, Enter sends and Shift+Enter starts a new line.
    if (!touch && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (!generating) onsubmit();
    }
  }

  $effect(() => {
    value;
    if (field) grow();
  });
</script>

<div class="dock">
  {#if !empty && !generating}
    <button class="ghostwrite" onclick={onimpersonate} aria-label="替我写：让 AI 写下你接下来的行动，可以先写个大意">替我写</button>
  {/if}
  <textarea
    bind:this={field}
    bind:value
    id="beat-input"
    rows="1"
    placeholder="动作 · “台词” · （安排）"
    aria-label="你的行动或对白：动作直接写，台词加引号，想让接下来发生的事写在括号里"
    onkeydown={keydown}
  ></textarea>
  <button class="act" class:ghost={generating} onclick={act}>{label}</button>
</div>

<style>
  .dock {
    display: flex;
    align-items: flex-end;
    gap: 10px;
    padding: 10px 14px calc(12px + env(safe-area-inset-bottom, 0px));
    border-top: 1px solid var(--line);
    background: var(--bg);
  }
  textarea {
    flex: 1;
    min-width: 0;
    resize: none;
    border: 1px solid var(--line);
    border-radius: 20px;
    background: var(--field);
    color: var(--ink);
    font: 16px/1.5 var(--sans);
    padding: 8px 14px;
    outline: none;
    max-height: 120px;
    overflow-y: hidden;
  }
  textarea::placeholder {
    color: var(--mute);
  }
  textarea:focus {
    border-color: var(--accent-line);
  }
  .act {
    flex: none;
    min-width: 64px;
    height: 40px;
    padding: 0 18px;
    border-radius: 20px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 15px;
    transition: transform 0.1s;
  }
  .act:active {
    transform: scale(0.96);
  }
  .ghostwrite {
    flex: none;
    height: 40px;
    padding: 0 4px;
    font-size: 13px;
    color: var(--accent);
    white-space: nowrap;
  }
  .act.ghost {
    background: transparent;
    color: var(--accent);
    box-shadow: inset 0 0 0 1px var(--accent);
  }
</style>
