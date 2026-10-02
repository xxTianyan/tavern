<script lang="ts">
  import { onMount } from 'svelte';
  import type { Character, CharacterFields, CharacterInput, CharacterKind } from '../../../shared/types.ts';
  import { emptyFields } from '../../../shared/stcard.ts';
  import * as api from '../lib/api.ts';
  import { go } from '../lib/router.svelte.ts';
  import { draft } from '../lib/draft.svelte.ts';
  import { imageToPng, saveFromUrl } from '../lib/files.ts';
  import { autosize } from '../lib/autosize.ts';
  import Avatar from '../components/Avatar.svelte';

  let { id = null, kind: initialKind = 'character' }: { id?: number | null; kind?: CharacterKind } = $props();

  let fields = $state<CharacterFields>(emptyFields());
  let kind = $state<CharacterKind>('character');
  let adult = $state(false);
  let brief = $state('');
  let source = $state<Character['source']>('manual');
  let card: unknown = undefined;
  let color = $state('#7a6340');
  let avatarUrl = $state<string | null>(null);
  let newAvatar = $state<string | null | undefined>(undefined);
  let loaded = $state(false);
  let showMore = $state(false);
  let saving = $state(false);
  let condensing = $state(false);
  let translating = $state(false);
  let confirmDelete = $state(false);
  let error = $state('');
  let avatarInput: HTMLInputElement;

  onMount(async () => {
    if (id) {
      try {
        const c = await api.getCharacter(id);
        const { kind: k, adult: a, brief: b, source: s, color: col, avatarUrl: url } = c;
        fields = { ...emptyFields(), ...pick(c) };
        kind = k;
        adult = a;
        brief = b;
        source = s;
        color = col;
        avatarUrl = url;
      } catch {
        go('/characters', true);
        return;
      }
    } else {
      kind = initialKind;
      const d = draft.value;
      draft.value = null;
      if (d) {
        fields = { ...emptyFields(), ...pick(d) };
        adult = d.adult;
        source = d.source ?? 'manual';
        card = d.card;
        if (d.avatar) {
          newAvatar = d.avatar;
          avatarUrl = `data:image/png;base64,${d.avatar}`;
        }
      }
    }
    showMore = !!(fields.scenario || fields.firstMessage || fields.example || fields.notes);
    loaded = true;
  });

  function pick(src: CharacterFields): CharacterFields {
    const f = emptyFields();
    for (const k of Object.keys(f) as (keyof CharacterFields)[]) f[k] = src[k] ?? '';
    return f;
  }

  const main: { key: keyof CharacterFields; label: string; placeholder: string }[] = [
    { key: 'summary', label: '一句话简介', placeholder: '港口情报商，话少，记仇也记恩' },
    { key: 'appearance', label: '外貌', placeholder: '身材、长相、穿着、标志性的小细节' },
    { key: 'personality', label: '性格', placeholder: '外冷内热，嘴硬心软' },
    { key: 'speech', label: '说话方式', placeholder: '语气、口头禅、说话的节奏' },
    { key: 'background', label: '背景', placeholder: '经历、现状、和他人的关系、藏着的秘密' },
  ];
  const more: { key: keyof CharacterFields; label: string; placeholder: string }[] = [
    { key: 'scenario', label: '常用场景', placeholder: '这个角色通常出现的场景' },
    { key: 'firstMessage', label: '开场白', placeholder: '角色第一次出场时说的话' },
    { key: 'example', label: '示例对话', placeholder: '几段能体现说话风格的对白' },
    { key: 'notes', label: '其他设定', placeholder: '导入的角色卡里无法归类的设定会放在这里' },
  ];

  async function changeAvatar(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    (e.currentTarget as HTMLInputElement).value = '';
    if (!file) return;
    try {
      newAvatar = await imageToPng(file);
      avatarUrl = `data:image/png;base64,${newAvatar}`;
    } catch (err) {
      error = (err as Error).message;
    }
  }

  function backToList() {
    const back = draft.returnTo;
    draft.returnTo = null;
    go(back ?? (kind === 'persona' ? '/characters/persona' : '/characters'));
  }

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (!fields.name.trim()) {
      error = '给角色起个名字';
      return;
    }
    if (!adult) {
      error = '请确认这个角色是成年人';
      return;
    }
    saving = true;
    error = '';
    const input: CharacterInput = { ...fields, kind, adult, brief, source, avatar: newAvatar, card };
    try {
      const saved = id ? await api.updateCharacter(id, input) : await api.createCharacter(input);
      if (draft.returnTo) draft.created = saved;
      backToList();
    } catch (err) {
      error = (err as Error).message;
      saving = false;
    }
  }

  // A card written mostly in Latin script (usually an English card from the web).
  const foreign = $derived.by(() => {
    const text = Object.values(fields).join('');
    const latin = (text.match(/[A-Za-z]/g) ?? []).length;
    const cjk = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
    return latin > 40 && latin > cjk * 2;
  });

  async function translateAll() {
    translating = true;
    error = '';
    try {
      fields = await api.translateCharacter($state.snapshot(fields));
    } catch (err) {
      error = (err as Error).message;
    } finally {
      translating = false;
    }
  }

  async function recondense() {
    if (!id) return;
    condensing = true;
    error = '';
    try {
      brief = (await api.regenerateBrief(id)).brief;
    } catch (err) {
      error = (err as Error).message;
    } finally {
      condensing = false;
    }
  }

  async function remove() {
    if (!id) return;
    await api.deleteCharacter(id);
    backToList();
  }

  async function exportCard(format: 'png' | 'json') {
    try {
      await saveFromUrl(`/api/characters/${id}/export?format=${format}`, `${fields.name}.${format}`);
    } catch (err) {
      error = (err as Error).message;
    }
  }
</script>

<main>
  <nav class="bar">
    <button type="button" aria-label="返回" onclick={backToList}>‹</button>
    <span>{id ? '编辑' : '新'}{kind === 'persona' ? '身份' : '角色'}</span>
    <span class="spacer"></span>
  </nav>

  {#if loaded}
    <form class="scroll" onsubmit={save} novalidate>
      <div class="top">
        <button type="button" class="avatar" aria-label="更换头像" onclick={() => avatarInput.click()}>
          <Avatar name={fields.name} {color} url={avatarUrl} size={84} />
          <span>{avatarUrl ? '更换头像' : '添加头像'}</span>
        </button>
        <div class="names">
          <input class="name" id="char-name" bind:value={fields.name} placeholder="名字" aria-label="名字" />
          <input class="age" id="char-age" bind:value={fields.age} placeholder="年龄，例如三十二岁" aria-label="年龄" />
        </div>
      </div>
      {#if foreign}
        <div class="foreign">
          <p>这张角色卡是外文的。翻译成中文后，名字和设定会更好地融进故事。</p>
          <button type="button" onclick={translateAll} disabled={translating}>
            {translating ? '正在翻译，长卡片要等半分钟左右……' : '翻译成中文'}
          </button>
        </div>
      {/if}
      {#if source === 'import' && !id}
        <p class="note">已从角色卡读取。原卡的描述放在下面"更多设定 → 其他设定"里，可以按需整理到对应的项目。</p>
      {/if}

      {#each main as f}
        <label class="field">
          <span>{f.label}</span>
          <textarea id="char-{f.key}" bind:value={fields[f.key]} rows="1" placeholder={f.placeholder} use:autosize={fields[f.key]}></textarea>
        </label>
      {/each}

      <button type="button" class="toggle" onclick={() => (showMore = !showMore)}>
        {showMore ? '收起更多设定' : '更多设定'} <span aria-hidden="true">{showMore ? '︿' : '﹀'}</span>
      </button>
      {#if showMore}
        {#each more as f}
          <label class="field">
            <span>{f.label}</span>
            <textarea id="char-{f.key}" bind:value={fields[f.key]} rows="1" placeholder={f.placeholder} use:autosize={fields[f.key]}></textarea>
          </label>
        {/each}
      {/if}

      {#if id}
        <div class="brief">
          <div class="brief-head">
            <span>给模型看的精简版</span>
            <button type="button" onclick={recondense} disabled={condensing}>{condensing ? '正在精简……' : '重新精简'}</button>
          </div>
          <textarea id="char-brief" bind:value={brief} rows="1" use:autosize={brief} placeholder="设定较短时留空即可，生成时直接使用上面的全部内容。"></textarea>
        </div>
      {/if}

      <label class="check">
        <input id="char-adult" type="checkbox" bind:checked={adult} onchange={() => (error = '')} />
        <span>{kind === 'persona' ? '这个身份是成年人' : 'TA 是成年人'}</span>
      </label>

      {#if error}<p class="error">{error}</p>{/if}
      <button class="submit" type="submit" disabled={saving}>{saving ? '正在保存……' : '保存'}</button>

      {#if id}
        <div class="extra">
          <button type="button" onclick={() => exportCard('png')}>导出为图片卡</button>
          <button type="button" onclick={() => exportCard('json')}>导出为文本卡</button>
        </div>
        {#if confirmDelete}
          <div class="confirm">
            <p>删除「{fields.name}」？已经在故事里出场的角色不受影响。</p>
            <div class="buttons">
              <button type="button" onclick={() => (confirmDelete = false)}>取消</button>
              <button type="button" class="danger" onclick={remove}>删除</button>
            </div>
          </div>
        {:else}
          <button type="button" class="delete" onclick={() => (confirmDelete = true)}>删除这个{kind === 'persona' ? '身份' : '角色'}</button>
        {/if}
      {/if}
    </form>
  {/if}
</main>

<input bind:this={avatarInput} type="file" accept="image/*" hidden onchange={changeAvatar} />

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
  .top {
    display: flex;
    gap: 16px;
    align-items: center;
  }
  .avatar {
    display: grid;
    justify-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--accent);
  }
  .names {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 2px;
  }
  /* Fields read like a page of text: no boxes, they grow with their content. */
  input:not([type='checkbox']),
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
  .name {
    font-size: 24px;
    font-weight: 600;
    line-height: 1.4;
  }
  .age {
    font: 14px/1.6 var(--sans);
    color: var(--mute);
  }
  .field {
    display: grid;
    gap: 2px;
    min-width: 0;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--line);
  }
  .field > span {
    font-size: 12px;
    letter-spacing: 0.1em;
    color: var(--mute);
  }
  ::placeholder {
    color: var(--mute);
    opacity: 0.7;
  }
  .note {
    margin: 0;
    font-size: 13px;
    line-height: 1.7;
    color: var(--accent);
  }
  .foreign {
    display: grid;
    gap: 10px;
    padding: 14px;
    border-radius: 14px;
    border: 1px solid var(--accent-line);
    font-size: 14px;
    line-height: 1.7;
  }
  .foreign p {
    margin: 0;
  }
  .foreign button {
    justify-self: start;
    padding: 8px 16px;
    border-radius: 18px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 14px;
  }
  .foreign button:disabled {
    opacity: 0.7;
  }
  .toggle {
    justify-self: start;
    font-size: 14px;
    color: var(--accent);
  }
  .brief {
    display: grid;
    gap: 6px;
    padding: 14px;
    border-radius: 14px;
    background: var(--highlight);
  }
  .brief textarea {
    font-size: 15px;
  }
  .brief-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 13px;
    color: var(--mute);
  }
  .brief-head button {
    color: var(--accent);
    font-size: 13px;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .check input {
    width: 20px;
    height: 20px;
    accent-color: var(--accent);
  }
  .check span {
    font-size: 15px;
    color: var(--ink);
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
  .extra {
    display: flex;
    gap: 10px;
  }
  .extra button {
    flex: 1;
    padding: 10px;
    border: 1px solid var(--line);
    border-radius: 12px;
    font-size: 14px;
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
