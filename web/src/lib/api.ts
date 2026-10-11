import type {
  WorldBook,
  WorldEntry,
  WorldEntryInput,
  WorldSettings,
  BackupInfo,
  Beat,
  BranchInfo,
  Chapter,
  StoryMemory,
  StoryState,
  Character,
  CharacterCandidate,
  CharacterFields,
  CharacterInput,
  CharacterKind,
  GenEvent,
  ImpersonateEvent,
  ModelInfo,
  ModelStatus,
  NewStoryInput,
  StoryDetail,
  StoryPatch,
  StorySummary,
  Style,
  StyleDraft,
  StyleFields,
  Pov,
} from '../../../shared/types.ts';
import { auth } from './auth.svelte.ts';

// Throws the server's message for a failed response. A 401 means this device needs the password,
// which switches the app to the sign-in page.
async function fail(res: Response, fallback = '请求失败'): Promise<never> {
  const body = await res.json().catch(() => null);
  if (res.status === 401 && body?.auth) auth.state = body.auth;
  throw new Error(body?.error ?? `${fallback}（${res.status}）`);
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  if (!res.ok) await fail(res);
  return res.json();
}

const send = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

export type AuthState = 'ok' | 'login' | 'setup';
export const getAuth = () => json<{ state: AuthState; local: boolean; hasPassword: boolean; min: number }>('/api/auth');
export const setupPassword = (password: string) => json('/api/auth/setup', send('POST', { password }));
export const login = (password: string) => json('/api/auth/login', send('POST', { password }));
export const changePassword = (current: string, password: string) =>
  json('/api/auth/password', send('PUT', { current, password }));
export const getVersion = () => json<{ id: string }>('/api/version');
export const getGeneration = () => json<{ storyId: number | null }>('/api/generation');

export const getApp = () => json<{ lastStoryId: number | null }>('/api/app');
export const getStatus = () => json<ModelStatus>('/api/status');
export const listModels = () => json<ModelInfo[]>('/api/models');
// For DeepSeek, `kind: 'deepseek'` with the model name and API key (left empty to keep the saved key).
export interface ModelFields {
  name: string;
  url?: string;
  kind?: 'deepseek';
  apiKey?: string;
  thinking?: boolean;
  selfCheck?: boolean;
  extraPrompt?: string;
  samplers?: Record<string, number>;
}
export const addModel = (f: ModelFields) => json('/api/models', send('POST', f));
export const updateModel = (id: string, f: ModelFields) => json(`/api/models/${id}`, send('PUT', f));
export const deleteModel = (id: string) => json(`/api/models/${id}`, send('DELETE'));
export const preferModel = (id: string) => json(`/api/models/${id}/preferred`, send('PUT'));
export const listStories = () => json<StorySummary[]>('/api/stories');
export const getStory = (id: number) => json<StoryDetail>(`/api/stories/${id}`);
export const createStory = (input: NewStoryInput) => json<{ id: number }>('/api/stories', send('POST', input));
export const updateStory = (id: number, patch: StoryPatch) => json(`/api/stories/${id}`, send('PATCH', patch));
// Deletes one branch, or with `family` the story and all of its branches.
export const deleteStory = (id: number, family = false) =>
  json(`/api/stories/${id}${family ? '?family=1' : ''}`, send('DELETE'));
export const listBranches = (id: number) => json<BranchInfo[]>(`/api/stories/${id}/branches`);
export const copyStory = (id: number) => json<{ id: number }>(`/api/stories/${id}/copy`, send('POST'));
export const clearStory = (id: number) => json(`/api/stories/${id}/clear`, send('POST'));
export const stopGeneration = () => json('/api/generation/stop', send('POST'));

export const listCharacters = () => json<Character[]>('/api/characters');
export const getCharacter = (id: number) => json<Character>(`/api/characters/${id}`);
export const createCharacter = (input: CharacterInput) => json<Character>('/api/characters', send('POST', input));
export const updateCharacter = (id: number, input: CharacterInput) =>
  json<Character>(`/api/characters/${id}`, send('PUT', input));
export const deleteCharacter = (id: number) => json(`/api/characters/${id}`, send('DELETE'));
export const copyCharacter = (id: number) => json<Character>(`/api/characters/${id}/copy`, send('POST'));
export const regenerateBrief = (id: number) => json<{ brief: string }>(`/api/characters/${id}/brief`, send('POST'));
export const translateCharacter = (fields: CharacterFields) =>
  json<CharacterFields>('/api/characters/translate', send('POST', { fields }));
export const brainstorm = (idea: string, kind: CharacterKind, avoid: string[]) =>
  json<CharacterCandidate>('/api/characters/candidates', send('POST', { idea, kind, avoid }));

export const listStyles = () => json<Style[]>('/api/styles');
export const getStyle = (id: number) => json<Style>(`/api/styles/${id}`);
export const createStyle = (f: StyleFields) => json<Style>('/api/styles', send('POST', f));
export const updateStyle = (id: number, f: StyleFields) => json<Style>(`/api/styles/${id}`, send('PUT', f));
export const deleteStyle = (id: number) => json(`/api/styles/${id}`, send('DELETE'));
export const copyStyle = (id: number) => json<Style>(`/api/styles/${id}/copy`, send('POST'));
export const draftStyle = (idea: string, pov: Pov) => json<StyleDraft>('/api/styles/draft', send('POST', { idea, pov }));
export const describeStyle = (sample: string) =>
  json<Omit<StyleDraft, 'sample'>>('/api/styles/describe', send('POST', { sample }));

export function savePosition(id: number, beatId: number | null, para = 0): void {
  fetch(`/api/stories/${id}/position`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ beatId, para }),
    keepalive: true,
  }).catch(() => {});
}

// Reads a stream of server events, calling onEvent for each.
async function streamEvents<E = GenEvent>(url: string, body: unknown, onEvent: (e: E) => void): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) await fail(res);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let sep: number;
    while ((sep = buffer.indexOf('\n\n')) !== -1) {
      const line = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      if (line.startsWith('data: ')) onEvent(JSON.parse(line.slice(6)));
    }
  }
}

// 替我写: streams a suggested move for the protagonist. Nothing is saved.
export const impersonate = (id: number, hint: string, onEvent: (e: ImpersonateEvent) => void) =>
  streamEvents<ImpersonateEvent>(`/api/stories/${id}/impersonate`, { hint }, onEvent);

// Writes the next beat.
export const writeBeat = (id: number, input: string, onEvent: (e: GenEvent) => void) =>
  streamEvents(`/api/stories/${id}/beats`, { input }, onEvent);

// Rewrites a beat; what followed it is dropped once the new text is saved.
export const regenerateBeat = (id: number, beatId: number, onEvent: (e: GenEvent) => void) =>
  streamEvents(`/api/stories/${id}/beats/${beatId}/regenerate`, {}, onEvent);

// Writes more of the last beat; the result is saved as a new version of it.
export const continueBeat = (id: number, beatId: number, onEvent: (e: GenEvent) => void) =>
  streamEvents(`/api/stories/${id}/beats/${beatId}/continue`, {}, onEvent);

export const getMemory = (id: number) => json<{ memory: StoryMemory; chapters: Chapter[] }>(`/api/stories/${id}/memory`);
export const retryMemory = (id: number) => json(`/api/stories/${id}/memory/retry`, send('POST'));
export const saveState = (id: number, state: StoryState) => json(`/api/stories/${id}/state`, send('PUT', { state }));
export const saveSynopsis = (id: number, text: string) => json(`/api/stories/${id}/synopsis`, send('PUT', { text }));
export const updateSummary = (id: number, sid: number, text: string) =>
  json(`/api/stories/${id}/summaries/${sid}`, send('PUT', { text }));
export const deleteSummary = (id: number, sid: number) => json(`/api/stories/${id}/summaries/${sid}`, send('DELETE'));

export const editBeat = (id: number, beatId: number, text: string) =>
  json<Beat>(`/api/stories/${id}/beats/${beatId}`, send('PUT', { text }));
export const showVersion = (id: number, beatId: number, version: number) =>
  json<Beat>(`/api/stories/${id}/beats/${beatId}/version`, send('PUT', { version }));
export const deleteAfter = (id: number, beatId: number) =>
  json<{ removed: number }>(`/api/stories/${id}/beats/${beatId}/after`, send('DELETE'));
export const branchAt = (id: number, beatId: number) =>
  json<{ id: number; beatId: number }>(`/api/stories/${id}/branch`, send('POST', { beatId }));

// ---------- export, import and backup ----------

export const importStory = (file: unknown) => json<{ id: number }>('/api/stories/import', send('POST', file));
export const listBackups = () => json<BackupInfo[]>('/api/backups');
export const restoreBackupFile = (file: File) =>
  fetch('/api/backup/restore', { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: file }).then(
    async (res) => {
      if (!res.ok) await fail(res, '恢复失败');
    },
  );
export const restoreSavedBackup = (name: string) =>
  json(`/api/backups/${encodeURIComponent(name)}/restore`, send('POST'));

// ---------- world book ----------

export const getWorld = (id: number) => json<WorldBook>(`/api/stories/${id}/world`);
export const addWorldEntries = (id: number, entries: Partial<WorldEntryInput>[], replaceSource?: string) =>
  json<{ ids: number[] }>(`/api/stories/${id}/world/entries`, send('POST', { entries, replaceSource }));
export const updateWorldEntry = (id: number, entryId: number, entry: Partial<WorldEntryInput>) =>
  json<WorldEntry>(`/api/stories/${id}/world/entries/${entryId}`, send('PUT', entry));
export const deleteWorldEntry = (id: number, entryId: number) =>
  json(`/api/stories/${id}/world/entries/${entryId}`, send('DELETE'));
export const deleteWorldSource = (id: number, source: string) =>
  json(`/api/stories/${id}/world/entries?source=${encodeURIComponent(source)}`, send('DELETE'));
export const saveWorldSettings = (id: number, settings: WorldSettings) =>
  json<WorldSettings>(`/api/stories/${id}/world/settings`, send('PUT', settings));
export const translateWorld = (id: number) => json(`/api/stories/${id}/world/translate`, send('POST'));
