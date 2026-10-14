<script lang="ts">
  import { onMount } from 'svelte';
  import type { BackupInfo, CloudKind, ModelInfo } from '../../../shared/types.ts';
  import { samplerParams } from '../../../shared/samplers.ts';
  import * as api from '../lib/api.ts';
  import { go } from '../lib/router.svelte.ts';
  import { saveFromUrl } from '../lib/files.ts';
  import { getTheme, setTheme, type Theme } from '../lib/theme.ts';
  import { getSpeed, setSpeed, type Speed } from '../lib/pace.ts';
  import TabBar from '../components/TabBar.svelte';

  let backups = $state<BackupInfo[]>([]);
  let storyInput: HTMLInputElement;
  let backupInput: HTMLInputElement;
  let busy = $state('');
  let error = $state('');
  let done = $state('');
  // Which section the messages above belong to.
  let msgAt = $state<'models' | 'password' | 'data'>('data');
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

  // ----- 模型 -----
  let models = $state<ModelInfo[] | null>(null);
  // The model being edited ('new' for one being added), with the form's fields.
  let editing = $state<string | null>(null);
  let modelName = $state('');
  let modelUrl = $state('');
  // A cloud model's fields; `cloud` says which kind of form is open (null: KoboldCpp).
  let cloud = $state<CloudKind | null>(null);
  let thinking = $state(true);
  let selfCheck = $state(true);
  let extraPrompt = $state('');
  let apiKey = $state('');
  let keySaved = $state(false);
  // 写作参数 of the model being edited, and its defaults (none for a model not saved yet).
  let params = $state<Record<string, number>>({});
  let defaults = $state<Record<string, number> | null>(null);
  let offline = $state(false);
  async function loadModels() {
    models = null;
    try {
      models = await api.listModels();
    } catch {
      models = [];
    }
  }
  onMount(loadModels);
  const CLOUD: Record<CloudKind, { name: string; keyFrom: string; note: string }> = {
    deepseek: {
      name: 'DeepSeek',
      keyFrom: 'platform.deepseek.com',
      note: '故事内容会发到 DeepSeek 的服务器。DeepSeek 有内容审核，部分内容可能写不出来。',
    },
    gemini: {
      name: 'Gemini',
      keyFrom: 'aistudio.google.com',
      note: '用的是 Gemini 3.8 Flash，故事内容会发到 Google 的服务器；免费额度下 Google 可能用这些内容改进产品。安全过滤已经关掉，但部分内容仍可能被拦截。',
    },
  };
  function editModel(m: ModelInfo | null, asCloud: CloudKind | null = null) {
    editing = m?.id ?? 'new';
    cloud = m ? (m.kind ?? null) : asCloud;
    modelName = m?.name ?? (cloud ? CLOUD[cloud].name : '');
    modelUrl = m?.url ?? (cloud ? '' : 'http://127.0.0.1:5002');
    thinking = m?.thinking ?? !!cloud;
    selfCheck = m?.selfCheck ?? !!cloud;
    extraPrompt = m?.extraPrompt ?? '';
    defaults = m ? m.proseDefaults : null;
    params = m ? { ...m.proseDefaults, ...m.samplers } : {};
    offline = !!m && !m.online && !cloud;
    apiKey = '';
    keySaved = !!m?.hasKey;
    error = done = '';
  }
  function saveModel(e: SubmitEvent) {
    e.preventDefault();
    const id = editing;
    // Only what differs from the defaults is kept, so a default that changes later still applies.
    const samplers = Object.fromEntries(Object.entries(params).filter(([k, v]) => defaults && v !== defaults[k]));
    const fields: api.ModelFields = cloud
      ? { name: modelName, kind: cloud, thinking, selfCheck, extraPrompt, apiKey, samplers }
      : { name: modelName, url: modelUrl, thinking, selfCheck, extraPrompt, samplers };
    task('正在保存……', async () => {
      if (id === 'new') await api.addModel(fields);
      else if (id) await api.updateModel(id, fields);
      editing = null;
      await loadModels();
    }, 'models');
  }
  function removeModel(id: string) {
    task('', async () => {
      await api.deleteModel(id);
      editing = null;
      await loadModels();
    }, 'models');
  }
  function prefer(id: string) {
    task('', async () => {
      await api.preferModel(id);
      await loadModels();
    }, 'models');
  }

  // ----- 配色 -----
  let theme = $state<Theme>(getTheme());
  const themes: { key: Theme; label: string }[] = [
    { key: 'system', label: '跟随系统' },
    { key: 'light', label: '纸书' },
    { key: 'dark', label: '夜读' },
  ];
  function pickTheme(t: Theme) {
    theme = t;
    setTheme(t);
  }

  // ----- 文字速度 -----
  let speed = $state<Speed>(getSpeed());
  const speeds: { key: Speed; label: string }[] = [
    { key: 'slow', label: '慢' },
    { key: 'normal', label: '适中' },
    { key: 'fast', label: '快' },
    { key: 'instant', label: '不限' },
  ];
  function pickSpeed(s: Speed) {
    speed = s;
    setSpeed(s);
  }

  // ----- 访问密码 -----
  let changing = $state(false);
  let current = $state('');
  let next = $state('');
  let again = $state('');
  function savePassword(e: SubmitEvent) {
    e.preventDefault();
    msgAt = 'password';
    done = '';
    if (next.length < 4) return (error = '新密码至少 4 位');
    if (next !== again) return (error = '两次输入的新密码不一样');
    task('正在保存……', async () => {
      await api.changePassword(current, next);
      changing = false;
      current = next = again = '';
      done = '密码已修改。其他设备需要用新密码重新进入。';
    }, 'password');
  }

  async function task(label: string, fn: () => Promise<void>, at: 'models' | 'password' | 'data' = 'data') {
    msgAt = at;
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

{#snippet messages(at: 'models' | 'password' | 'data')}
  {#if msgAt === at}
    {#if busy}<p class="status">{busy}</p>{/if}
    {#if done}<p class="status">{done}</p>{/if}
    {#if error}<p class="error">{error}</p>{/if}
  {/if}
{/snippet}

{#snippet modelForm(removable: string | null)}
  <form class="password" onsubmit={saveModel}>
    {#if cloud}
      <input id="model-name" placeholder="名字" bind:value={modelName} />
      <input
        id="model-key"
        type="password"
        autocapitalize="off"
        autocorrect="off"
        autocomplete="off"
        placeholder={keySaved ? 'API Key 已填写，留空不改' : `API Key（在 ${CLOUD[cloud].keyFrom} 创建）`}
        bind:value={apiKey}
      />
      <p class="lead">{CLOUD[cloud].note}</p>
    {:else}
      <input id="model-name" placeholder="名字，比如：27B 精写" bind:value={modelName} />
      <input id="model-url" inputmode="url" autocapitalize="off" autocorrect="off" placeholder="地址，比如：http://127.0.0.1:5002" bind:value={modelUrl} />
    {/if}
    <div class="chips">
      <button type="button" class="chip" class:on={thinking} onclick={() => (thinking = true)}>先思考再写</button>
      <button type="button" class="chip" class:on={!thinking} onclick={() => (thinking = false)}>直接写</button>
    </div>
    <p class="lead">先思考再写：写每一段前先想好这段怎么写，核对前文，情节更有章法。</p>
    <div class="chips">
      <button type="button" class="chip" class:on={selfCheck} onclick={() => (selfCheck = true)}>写完自检</button>
      <button type="button" class="chip" class:on={!selfCheck} onclick={() => (selfCheck = false)}>不检查</button>
    </div>
    <p class="lead">写完自检：每段写完后对照前文检查，发现前后矛盾就改一遍，原版留作上一个版本。</p>
    <h3 class="extra-head">附加提示词</h3>
    <textarea
      id="model-extra"
      rows="6"
      maxlength="4000"
      placeholder="可以不填。比如从 SillyTavern 预设里摘出来的要求"
      bind:value={extraPrompt}
    ></textarea>
    <p class="lead">这个模型写正文、替我写时都会带上这段话，所有故事都生效。{extraPrompt.trim() ? `约 ${extraPrompt.trim().length} 字，会占用前文记忆的空间。` : ''}</p>
    {#if defaults}
      {@const idle = cloud === 'deepseek' && thinking}
      <div class="params-head">
        <h3>写作参数</h3>
        <button type="button" class="link" onclick={() => (params = { ...defaults })}>恢复默认</button>
      </div>
      {#if idle}
        <p class="lead">先思考再写时，DeepSeek 用自己的参数，下面的设置不生效。</p>
      {:else if offline}
        <p class="lead">模型没在运行，看不出大小，默认值按小模型显示。</p>
      {/if}
      <div class="params" class:idle>
        {#each samplerParams(!!cloud) as p (p.key)}
          <label class="param">
            <span class="param-name">{p.name}<b>{params[p.key]?.toFixed(2)}</b></span>
            <input type="range" min={p.min} max={p.max} step={p.step} disabled={idle} bind:value={params[p.key]} />
            <small>{p.hint}</small>
          </label>
        {/each}
      </div>
    {/if}
    <div class="buttons">
      {#if removable}<button type="button" class="danger" disabled={!!busy} onclick={() => removeModel(removable)}>删除</button>{/if}
      <button type="button" onclick={() => (editing = null)}>取消</button>
      <button type="submit" class="primary" disabled={!!busy || (cloud ? !keySaved && !apiKey.trim() : !modelUrl.trim())}>保存</button>
    </div>
  </form>
{/snippet}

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
      <h2>模型</h2>
      <p class="lead">所有故事都用标着"使用中"的模型。它是本地模型但没在运行时，会改用另一个正在运行的本地模型；不会自动换成云端模型。</p>
      {#if models === null}
        <p class="lead">检查中……</p>
      {:else}
        {#each models as m (m.id)}
          {#if editing === m.id}
            {@render modelForm(models.length > 1 ? m.id : null)}
          {:else}
            <div class="row">
              <button class="model" onclick={() => editModel(m)}>
                <span><i class="dot" class:on={m.online}></i>{m.name}</span>
                {#if m.kind}
                  <small>{m.online ? `可以使用 · ${m.thinking === false ? '直接写' : '先思考再写'}${m.selfCheck === false ? '' : ' · 写完自检'}` : (m.error ?? '连不上')}{m.balance ? ` · 余额 ${m.balance}` : ''}</small>
                {:else}
                  <small>{m.online ? `运行中 · ${m.thinking ? '先思考再写 · ' : ''}${m.selfCheck ? '写完自检 · ' : ''}${m.model}` : `没有运行 · ${m.url}`}</small>
                {/if}
              </button>
              {#if m.preferred}<em>使用中</em>{:else}<button class="link" disabled={!!busy} onclick={() => prefer(m.id)}>使用这个</button>{/if}
            </div>
          {/if}
        {/each}
        {#if editing === 'new'}
          {@render modelForm(null)}
        {:else}
          <button class="row" onclick={() => editModel(null)}><span>添加本地模型</span><em>KoboldCpp 的地址</em></button>
          <button class="row" onclick={() => editModel(null, 'deepseek')}><span>添加 DeepSeek</span><em>云端，需要 API Key</em></button>
          <button class="row" onclick={() => editModel(null, 'gemini')}><span>添加 Gemini</span><em>云端，需要 API Key</em></button>
        {/if}
        <button class="row" disabled={!!busy} onclick={loadModels}><span>重新检测</span><em>刚打开或关掉了模型</em></button>
      {/if}
      {@render messages('models')}
    </section>

    <section>
      <h2>配色</h2>
      <div class="chips">
        {#each themes as t (t.key)}
          <button class="chip" class:on={theme === t.key} onclick={() => pickTheme(t.key)}>{t.label}</button>
        {/each}
      </div>
    </section>

    <section>
      <h2>文字速度</h2>
      <p class="lead">正文一个字一个字出现的速度。模型写得太快时，屏幕跟着滚动会来不及看。</p>
      <div class="chips">
        {#each speeds as s (s.key)}
          <button class="chip" class:on={speed === s.key} onclick={() => pickSpeed(s.key)}>{s.label}</button>
        {/each}
      </div>
    </section>

    <section>
      <h2>访问密码</h2>
      <p class="lead">家里的其他设备需要输入密码才能打开一梦。运行一梦的电脑本身不需要。</p>
      {#if changing}
        <form class="password" onsubmit={savePassword}>
          <input id="pw-current" type="password" autocomplete="current-password" placeholder="原密码" bind:value={current} />
          <input id="pw-next" type="password" autocomplete="new-password" placeholder="新密码" bind:value={next} />
          <input id="pw-again" type="password" autocomplete="new-password" placeholder="再输入一次新密码" bind:value={again} />
          <div class="buttons">
            <button type="button" onclick={() => (changing = false)}>取消</button>
            <button type="submit" class="primary" disabled={!!busy || !next}>保存</button>
          </div>
        </form>
      {:else}
        <button class="row" onclick={() => ((changing = true), (error = ''), (done = ''))}>
          <span>修改密码</span><em>修改后其他设备要重新输入</em>
        </button>
      {/if}
      {@render messages('password')}
    </section>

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

    {@render messages('data')}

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
  .model {
    flex: 1;
    min-width: 0;
    text-align: left;
  }
  .model small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dot {
    display: inline-block;
    width: 7px;
    height: 7px;
    margin: 0 8px 2px 0;
    border-radius: 50%;
    background: var(--line);
  }
  .dot.on {
    background: var(--accent);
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
  .chips {
    display: flex;
    gap: 8px;
    margin-top: 10px;
  }
  .chip {
    padding: 6px 14px;
    border-radius: 16px;
    border: 1px solid var(--line);
    font-size: 14px;
  }
  .chip.on {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
  }
  .password {
    display: grid;
    gap: 8px;
    margin-top: 6px;
  }
  .extra-head {
    margin-top: 10px;
  }
  .password textarea {
    width: 100%;
    font: 15px/1.6 var(--sans);
    color: var(--ink);
    background: var(--field);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 9px 12px;
    outline: none;
    resize: none;
    overflow-y: auto;
    -webkit-appearance: none;
  }
  .password input:not([type='range']) {
    width: 100%;
    font: 16px var(--sans);
    color: var(--ink);
    background: var(--field);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 9px 12px;
    outline: none;
    -webkit-appearance: none;
  }
  .password ::placeholder {
    color: var(--mute);
  }
  .params-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-top: 10px;
  }
  h3 {
    margin: 0;
    font-size: 13px;
    font-weight: normal;
    color: var(--ink);
  }
  .params {
    display: grid;
    gap: 14px;
    margin: 4px 0 6px;
  }
  .params.idle {
    opacity: 0.45;
  }
  .param {
    display: grid;
    gap: 4px;
  }
  .param-name {
    display: flex;
    justify-content: space-between;
    font-size: 14px;
  }
  .param-name b {
    font-weight: normal;
    font-variant-numeric: tabular-nums;
    color: var(--accent);
  }
  .param input[type='range'] {
    width: 100%;
    margin: 2px 0;
    accent-color: var(--accent);
  }
  .param small {
    font-size: 12px;
    line-height: 1.6;
    color: var(--mute);
  }
  .buttons .primary {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
  }
</style>
