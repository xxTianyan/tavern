<script lang="ts">
  import { onMount } from 'svelte';
  import type { BackupInfo } from '../../../shared/types.ts';
  import * as api from '../lib/api.ts';
  import { go } from '../lib/router.svelte.ts';
  import { saveFromUrl } from '../lib/files.ts';
  import TabBar from '../components/TabBar.svelte';

  let backups = $state<BackupInfo[]>([]);
  let storyInput: HTMLInputElement;
  let backupInput: HTMLInputElement;
  let busy = $state('');
  let error = $state('');
  let done = $state('');
  // What is waiting for "确认恢复": a file picked from the phone, or a backup kept on the computer.
  let pending = $state<{ file: File } | { saved: BackupInfo } | null>(null);

  async function load() {
    try {
      backups = await api.listBackups();
    } catch {
      backups = [];
    }
  }
  onMount(load);

  async function task(label: string, fn: () => Promise<void>) {
    busy = label;
    error = '';
    done = '';
    try {
      await fn();
    } catch (err) {
      error = (err as Error).message;
    } finally {
      busy = '';
    }
  }

  function importStory(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    storyInput.value = '';
    if (!file) return;
    task('正在导入……', async () => {
      let data: unknown;
      try {
        data = JSON.parse(await file.text());
      } catch {
        throw new Error('这个文件不是一梦导出的故事');
      }
      const { id } = await api.importStory(data);
      go(`/story/${id}`);
    });
  }

  function pad(n: number) {
    return String(n).padStart(2, '0');
  }

  function downloadBackup() {
    const d = new Date();
    task('正在打包……', () =>
      saveFromUrl('/api/backup', `一梦备份-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.zip`),
    );
  }

  function pickBackup(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    backupInput.value = '';
    if (file) pending = { file };
  }

  function restore() {
    const p = pending;
    if (!p) return;
    pending = null;
    task('正在恢复……', async () => {
      if ('file' in p) await api.restoreBackupFile(p.file);
      else await api.restoreSavedBackup(p.saved.name);
      done = '已恢复。正在重新载入……';
      // Everything changed underneath the app; start over from the library.
      setTimeout(() => {
        location.hash = '#/';
        location.reload();
      }, 800);
    });
  }

  function when(iso: string): string {
    const d = new Date(iso);
    return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
  const kindLabel: Record<BackupInfo['kind'], string> = { auto: '每日自动备份', 'before-restore': '恢复前的数据' };
</script>

{#snippet confirm(what: string)}
  <div class="confirm">
    <p>{what}？现在的全部故事和角色会被替换。恢复前会自动保存一份现在的数据，万一恢复错了还能找回。</p>
    <div class="buttons">
      <button onclick={() => (pending = null)}>取消</button>
      <button class="danger" onclick={restore}>确认恢复</button>
    </div>
  </div>
{/snippet}

<main>
  <div class="scroll">
    <h1>设置</h1>

    <section>
      <h2>导入故事</h2>
      <p class="lead">在故事的 ⋯ 菜单里导出的故事文件，可以在这里导入，成为一个新故事。已有的故事不受影响。</p>
      <button class="row" disabled={!!busy} onclick={() => storyInput.click()}>
        <span>选择故事文件</span><em>.json</em>
      </button>
    </section>

    <section>
      <h2>备份</h2>
      <p class="lead">完整备份包含所有故事、分支、记忆和角色（含头像）。换电脑时，在旧电脑上下载备份，到新电脑上恢复。</p>
      <button class="row" disabled={!!busy} onclick={downloadBackup}>
        <span>下载完整备份</span><em>.zip</em>
      </button>
      <button class="row" disabled={!!busy} onclick={() => backupInput.click()}>
        <span>从备份文件恢复</span><em>替换现有的全部数据</em>
      </button>
      {#if pending && 'file' in pending}{@render confirm(`用"${pending.file.name}"恢复`)}{/if}
    </section>

    {#if busy}<p class="status">{busy}</p>{/if}
    {#if done}<p class="status">{done}</p>{/if}
    {#if error}<p class="error">{error}</p>{/if}

    <section>
      <h2>电脑上保存的备份</h2>
      <p class="lead">每天自动备份一次，保留最近一周；每次恢复之前的数据也会留着。</p>
      {#each backups as b (b.name)}
        <div class="row">
          <span>{when(b.at)}<small>{kindLabel[b.kind]} · {size(b.size)}</small></span>
          <button class="link" disabled={!!busy} onclick={() => (pending = { saved: b })}>恢复到这里</button>
        </div>
        {#if pending && 'saved' in pending && pending.saved.name === b.name}
          {@render confirm(`恢复到 ${when(b.at)} 的${kindLabel[b.kind]}`)}
        {/if}
      {:else}
        <p class="lead">还没有备份。</p>
      {/each}
    </section>

    <p class="later">访问密码和配色会在之后的版本加入。</p>
  </div>
  <TabBar active="settings" />
</main>

<input bind:this={storyInput} type="file" accept=".json,application/json" hidden onchange={importStory} />
<input bind:this={backupInput} type="file" accept=".zip,application/zip" hidden onchange={pickBackup} />

<style>
  main {
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  .scroll {
    flex: 1;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    padding: calc(12px + env(safe-area-inset-top, 0px)) 20px 32px;
    max-width: 600px;
    width: 100%;
    margin: 0 auto;
  }
  h1 {
    margin: 10px 0 8px;
    font-family: var(--serif);
    font-size: 30px;
    font-weight: 600;
    letter-spacing: 0.06em;
  }
  section {
    margin-top: 22px;
  }
  h2 {
    margin: 0;
    font-size: 12px;
    font-weight: normal;
    letter-spacing: 0.08em;
    color: var(--mute);
  }
  .lead {
    margin: 4px 0 6px;
    font-size: 13px;
    line-height: 1.7;
    color: var(--mute);
  }
  .row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    width: 100%;
    padding: 14px 2px;
    font-size: 15px;
    text-align: left;
    border-bottom: 1px solid var(--line);
  }
  .row:disabled {
    opacity: 0.5;
  }
  .row em {
    font-style: normal;
    font-size: 13px;
    color: var(--mute);
  }
  .row small {
    display: block;
    margin-top: 2px;
    font-size: 12px;
    color: var(--mute);
  }
  .link {
    flex: none;
    font-size: 14px;
    color: var(--accent);
  }
  .confirm {
    margin-top: 10px;
    padding: 14px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--sheet);
    font-size: 14px;
    line-height: 1.7;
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
    color: var(--danger);
    border-color: var(--danger);
  }
  .status {
    margin: 14px 0 0;
    font-size: 14px;
    color: var(--accent);
  }
  .error {
    margin: 14px 0 0;
    font-size: 14px;
    color: var(--danger);
  }
  .later {
    margin-top: 32px;
    font-size: 13px;
    color: var(--mute);
  }
</style>
