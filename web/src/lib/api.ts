import type {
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
  ModelStatus,
  NewStoryInput,
  StoryDetail,
  StoryPatch,
  StorySummary,
} from '../../../shared/types.ts';

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `请求失败（${res.status}）`);
  return res.json();
}

const send = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const getApp = () => json<{ lastStoryId: number | null }>('/api/app');
export const getStatus = () => json<ModelStatus>('/api/status');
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

export function savePosition(id: number, beatId: number | null, para = 0): void {
  fetch(`/api/stories/${id}/position`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ beatId, para }),
    keepalive: true,
  }).catch(() => {});
}

// Reads a stream of server events, calling onEvent for each.
async function streamEvents(url: string, body: unknown, onEvent: (e: GenEvent) => void): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) {
    const msg = (await res.json().catch(() => null))?.error ?? `请求失败（${res.status}）`;
    throw new Error(msg);
  }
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
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `恢复失败（${res.status}）`);
    },
  );
export const restoreSavedBackup = (name: string) =>
  json(`/api/backups/${encodeURIComponent(name)}/restore`, send('POST'));
