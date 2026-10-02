import type {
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
export const deleteStory = (id: number) => json(`/api/stories/${id}`, send('DELETE'));
export const copyStory = (id: number) => json<{ id: number }>(`/api/stories/${id}/copy`, send('POST'));
export const clearStory = (id: number) => json(`/api/stories/${id}/clear`, send('POST'));
export const stopGeneration = () => json('/api/generation/stop', send('POST'));

export function savePosition(id: number, beatId: number | null, para = 0): void {
  fetch(`/api/stories/${id}/position`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ beatId, para }),
    keepalive: true,
  }).catch(() => {});
}

// Writes the next beat, calling onEvent for each server event.
export async function writeBeat(id: number, input: string, onEvent: (e: GenEvent) => void): Promise<void> {
  const res = await fetch(`/api/stories/${id}/beats`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input }),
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
