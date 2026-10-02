// Translates imported world book entries into Chinese. Keywords matter most: English keywords never
// match Chinese prose, so each becomes the Chinese the story would actually use.
import { withGpu } from '../llm/gpu.ts';
import { objectGrammar } from '../llm/grammar.ts';
import { kobold } from '../llm/model.ts';
import { chatml, STOP } from '../llm/qwen.ts';
import { friendlyError } from '../llm/errors.ts';
import type { WorldEntry } from '../../shared/types.ts';
import { listEntries, updateEntry } from './repo.ts';

const GRAMMAR = objectGrammar([
  ['title', 'str'],
  ['keys', 'list'],
  ['secondaryKeys', 'list'],
  ['content', 'str'],
]);

const isRegex = (k: string) => /^\/.+\/[a-z]*$/s.test(k);
const LATIN = /[A-Za-z]/;

// Has text worth translating (regular-expression keywords are left alone).
export function needsTranslation(e: WorldEntry): boolean {
  const text = [e.title, e.content, ...e.keys.filter((k) => !isRegex(k)), ...e.secondaryKeys.filter((k) => !isRegex(k))];
  return text.some((t) => LATIN.test(t.replace(/\{\{(char|user)\}\}/gi, '')));
}

async function translateEntry(e: WorldEntry): Promise<Pick<WorldEntry, 'title' | 'keys' | 'secondaryKeys' | 'content'>> {
  const plain = (keys: string[]) => keys.filter((k) => !isRegex(k));
  const prompt = chatml([
    {
      role: 'system',
      content: `你是翻译，把互动小说世界书的一个条目翻译成自然流畅的简体中文。
要求：
- content：完整翻译，不删减、不添加，语气贴近原文。
- keys、secondaryKeys：关键词，用来在中文正文里查找这个条目。译成正文里实际会出现的中文写法；人名地名用通行的中文音译。一个词有常见的别称或简称时，可以多给一两个。
- 同一个名字在各字段里译法一致。{{char}}、{{user}} 原样保留。
- 只输出 JSON。`,
    },
    {
      role: 'user',
      content: JSON.stringify(
        { title: e.title, keys: plain(e.keys), secondaryKeys: plain(e.secondaryKeys), content: e.content },
        null,
        1,
      ),
    },
  ]);
  const budget = Math.min(4000, Math.ceil(e.content.length * 1.2) + 300);
  const text = await withGpu(
    () => kobold.generate(prompt, { maxLength: budget, temperature: 0.3, grammar: GRAMMAR, stop: STOP }),
    'low',
  );
  const out = JSON.parse(text);
  return {
    title: String(out.title ?? ''),
    keys: [...(out.keys ?? []), ...e.keys.filter(isRegex)],
    secondaryKeys: [...(out.secondaryKeys ?? []), ...e.secondaryKeys.filter(isRegex)],
    content: String(out.content ?? ''),
  };
}

// Progress of the translation running for each story.
const jobs = new Map<number, { done: number; total: number; failed: number; error?: string }>();

export function translation(storyId: number) {
  return jobs.get(storyId) ?? null;
}

// Translates, one entry at a time in the background, every entry that still has foreign text.
export function startTranslation(storyId: number): boolean {
  if (jobs.has(storyId)) return false;
  const todo = listEntries(storyId).filter(needsTranslation);
  if (todo.length === 0) return false;
  const job = { done: 0, total: todo.length, failed: 0 };
  jobs.set(storyId, job);
  (async () => {
    for (const e of todo) {
      try {
        const t = await translateEntry(e);
        if (t.content.trim() && t.keys.length > 0) updateEntry(storyId, e.id, t);
        else job.failed++;
      } catch (err) {
        job.failed++;
        console.warn(`世界书翻译失败（条目 ${e.id}）：${friendlyError(err)}`);
      }
      job.done++;
    }
  })().finally(() => setTimeout(() => jobs.delete(storyId), 60_000));
  return true;
}

// True when no translation is running (restoring a backup waits for this).
export function translationIdle(): boolean {
  return [...jobs.values()].every((j) => j.done >= j.total);
}
