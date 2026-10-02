<script lang="ts">
  import type { ModelStatus } from '../../../shared/types.ts';

  let { status, onclose, onreset }: {
    status: ModelStatus | null;
    onclose: () => void;
    onreset: () => void;
  } = $props();

  let confirming = $state(false);
</script>

<div class="scrim" role="presentation" onclick={onclose}></div>
<div class="sheet" role="dialog" aria-label="更多">
  <div class="grab"></div>
  <div class="row">
    <span>模型</span>
    <em>
      {#if !status}检查中……{:else if status.ok}{status.model} · {status.maxContext} 上下文{:else}连不上{/if}
    </em>
  </div>
  <div class="row muted"><span>登场角色、记忆、世界书……</span><em>后续版本</em></div>
  {#if confirming}
    <div class="confirm">
      <p>清空这个故事的全部内容，从开场重新写？</p>
      <div class="buttons">
        <button onclick={() => (confirming = false)}>取消</button>
        <button class="danger" onclick={onreset}>清空重来</button>
      </div>
    </div>
  {:else}
    <button class="row danger" onclick={() => (confirming = true)}><span>重新开始这个故事</span></button>
  {/if}
  <button class="cancel" onclick={onclose}>关闭</button>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    background: var(--scrim);
    animation: fade 0.2s ease-out;
  }
  .sheet {
    position: fixed;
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
  .row {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 2px;
    font-size: 15px;
    border-bottom: 1px solid var(--line);
    text-align: left;
  }
  .row em {
    font-style: normal;
    font-size: 13px;
    color: var(--mute);
    text-align: right;
    overflow-wrap: anywhere;
  }
  .muted span {
    color: var(--mute);
  }
  .danger {
    color: var(--danger);
  }
  .confirm {
    padding: 14px 2px;
    border-bottom: 1px solid var(--line);
    font-size: 15px;
  }
  .confirm p {
    margin: 0 0 12px;
  }
  .buttons {
    display: flex;
    gap: 10px;
  }
  .buttons button {
    flex: 1;
    padding: 10px;
    border-radius: 12px;
    border: 1px solid var(--line);
  }
  .buttons .danger {
    border-color: var(--danger);
  }
  .cancel {
    padding-top: 14px;
    font-size: 15px;
    color: var(--mute);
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
