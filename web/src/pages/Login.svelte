<script lang="ts">
  import * as api from '../lib/api.ts';

  let { mode }: { mode: 'login' | 'setup' } = $props();

  let password = $state('');
  let again = $state('');
  let busy = $state(false);
  let error = $state('');
  const MIN = 4;

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    if (mode === 'setup') {
      if (password.length < MIN) return (error = `密码至少 ${MIN} 位`);
      if (password !== again) return (error = '两次输入的密码不一样');
    }
    busy = true;
    try {
      if (mode === 'setup') await api.setupPassword(password);
      else await api.login(password);
      // Start the app over now that it may load data.
      location.reload();
    } catch (err) {
      error = (err as Error).message;
      busy = false;
    }
  }
</script>

<main>
  <form onsubmit={submit}>
    <h1>一梦</h1>
    {#if mode === 'setup'}
      <p class="lead">第一次使用，先设置一个访问密码。<br />家里的其他设备没有密码就打不开。</p>
    {:else}
      <p class="lead">输入访问密码</p>
    {/if}
    <input
      id="password"
      type="password"
      autocomplete={mode === 'setup' ? 'new-password' : 'current-password'}
      placeholder="密码"
      bind:value={password}
    />
    {#if mode === 'setup'}
      <input id="password-again" type="password" autocomplete="new-password" placeholder="再输入一次" bind:value={again} />
    {/if}
    {#if error}<p class="error">{error}</p>{/if}
    <button type="submit" disabled={busy || !password}>{busy ? '请稍候……' : mode === 'setup' ? '设置并进入' : '进入'}</button>
    {#if mode === 'login'}
      <p class="hint">忘记密码时，在运行一梦的电脑上执行 <code>npm run reset-password</code>，再重新设置。</p>
    {/if}
  </form>
</main>

<style>
  main {
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: env(safe-area-inset-top, 0px) 32px env(safe-area-inset-bottom, 0px);
  }
  form {
    width: 100%;
    max-width: 320px;
    display: grid;
    gap: 12px;
    margin-bottom: 12vh;
  }
  h1 {
    margin: 0;
    text-align: center;
    font-family: var(--serif);
    font-size: 34px;
    font-weight: 600;
    letter-spacing: 0.3em;
    text-indent: 0.3em;
  }
  .lead {
    margin: 0 0 8px;
    text-align: center;
    font-size: 14px;
    line-height: 1.8;
    color: var(--mute);
  }
  input {
    width: 100%;
    font: 16px var(--sans);
    color: var(--ink);
    background: var(--field);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 10px 12px;
    outline: none;
    -webkit-appearance: none;
  }
  ::placeholder {
    color: var(--mute);
  }
  button {
    padding: 11px;
    border-radius: 22px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 15px;
  }
  button:disabled {
    opacity: 0.5;
  }
  .error {
    margin: 0;
    font-size: 13px;
    color: var(--danger);
    text-align: center;
  }
  .hint {
    margin: 8px 0 0;
    font-size: 12px;
    line-height: 1.7;
    color: var(--mute);
    text-align: center;
  }
  code {
    font-size: 11px;
  }
</style>
