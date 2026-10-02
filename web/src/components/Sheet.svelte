<script lang="ts">
  import type { Snippet } from 'svelte';

  let { onclose, label, children }: { onclose: () => void; label: string; children: Snippet } = $props();
</script>

<div class="scrim" role="presentation" onclick={onclose}></div>
<div class="sheet" role="dialog" aria-label={label}>
  <div class="grab"></div>
  {@render children()}
  <button class="close" onclick={onclose}>关闭</button>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 10;
    background: var(--scrim);
    animation: fade 0.2s ease-out;
  }
  .sheet {
    position: fixed;
    z-index: 11;
    left: 0;
    right: 0;
    bottom: 0;
    max-width: 560px;
    margin: 0 auto;
    background: var(--sheet);
    border-radius: 18px 18px 0 0;
    padding: 10px 20px calc(16px + env(safe-area-inset-bottom, 0px));
    display: grid;
    animation: rise 0.25s ease-out;
  }
  .grab {
    width: 36px;
    height: 4px;
    border-radius: 4px;
    background: var(--line);
    margin: 0 auto 8px;
  }
  .close {
    padding-top: 14px;
    font-size: 15px;
    color: var(--mute);
  }
  .sheet :global(.row) {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding: 14px 2px;
    font-size: 15px;
    border-bottom: 1px solid var(--line);
    text-align: left;
    width: 100%;
  }
  .sheet :global(.row em) {
    font-style: normal;
    font-size: 13px;
    color: var(--mute);
    text-align: right;
    overflow-wrap: anywhere;
  }
  .sheet :global(.danger) {
    color: var(--danger);
  }
  .sheet :global(.head) {
    padding: 2px 2px 10px;
    border-bottom: 1px solid var(--line);
  }
  .sheet :global(.head h2) {
    margin: 0;
    font-family: var(--serif);
    font-size: 17px;
    font-weight: 600;
  }
  .sheet :global(.head p) {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--mute);
  }
  .sheet :global(.confirm) {
    padding: 14px 2px;
    border-bottom: 1px solid var(--line);
    font-size: 15px;
  }
  .sheet :global(.confirm p) {
    margin: 0 0 12px;
  }
  .sheet :global(.confirm .buttons) {
    display: flex;
    gap: 10px;
  }
  .sheet :global(.confirm .buttons button) {
    flex: 1;
    padding: 10px;
    border-radius: 12px;
    border: 1px solid var(--line);
  }
  .sheet :global(.confirm .buttons .danger) {
    border-color: var(--danger);
  }
  @keyframes rise {
    from {
      transform: translateY(100%);
    }
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
</style>
