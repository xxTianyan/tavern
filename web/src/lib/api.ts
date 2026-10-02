import type { GenEvent, ModelStatus, StoryView } from '../../../shared/types.ts';

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `请求失败（${res.status}）`);
  return res.json();
}

export const getStory = () => json<StoryView>('/api/story');
export const getStatus = () => json<ModelStatus>('/api/status');
export const resetStory = () => json<StoryView>('/api/story/reset', { method: 'POST' });
export const stopGeneration = () => json('/api/story/stop', { method: 'POST' });

// Writes the next beat, calling onEvent for each server event.
export async function writeBeat(input: string, onEvent: (e: GenEvent) => void): Promise<void> {
  const res = await fetch('/api/story/beats', {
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
