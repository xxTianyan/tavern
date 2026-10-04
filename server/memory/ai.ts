// Background model calls that keep a story's memory up to date.
import type { StoryState } from '../../shared/types.ts';
import { withGpu } from '../llm/gpu.ts';
import { CHINESE_TEXT, objectGrammar } from '../llm/grammar.ts';
import { kobold } from '../llm/model.ts';
import { chatml, STOP } from '../llm/qwen.ts';

export const STATE_GRAMMAR = objectGrammar([
  ['time', 'str'],
  ['place', 'str'],
  ['present', 'list'],
  ['people', 'list'],
  ['relations', 'list'],
  ['open', 'list'],
  ['items', 'list'],
  ['facts', 'list'],
  ['hidden', 'list'],
  ['chapterEnd', 'bool'],
  ['nextChapter', 'str'],
]);

const LIMITS: Partial<Record<keyof StoryState, number>> = {
  present: 6,
  people: 16,
  relations: 6,
  open: 6,
  items: 8,
  facts: 12,
  hidden: 4,
};

export interface Extraction {
  state: StoryState;
  chapterEnd: boolean;
  nextChapter: string;
}

const run = (prompt: string, maxLength: number, grammar: string, temperature = 0.3) =>
  withGpu(() => kobold.generate(prompt, { maxLength, temperature, grammar, stop: STOP, background: true }), 'low');

export interface StateInput {
  self: string;
  cast: string[];
  chapterBeats: number;
  previous: StoryState | null;
  text: string;
}

export function statePrompt(input: StateInput): string {
  return chatml([
    {
      role: 'system',
      content: `你负责维护一部互动小说的剧情状态。根据【上一份状态】和【新的正文】，输出更新后的完整状态。
要求：
- time：故事里此刻的时间；place：此刻的地点。都要简短。
- present：此刻在场的人物，不含主角，最多 6 个。
- people：人物档案。正文里出现过或被提到的每个有名字、有固定称呼的人物（不含主角，主角的名字也不算别人）各一条，写成"名字：身份、和主角的关系、特征"，40 字以内，最多 16 条。正文里写定的身份（年级、班级、职业、来历）照原样记下；上一份档案里的人物都要保留，有新信息就补进去，不要改掉已写定的内容。先只知道称呼、后来知道名字的，合并成一条，写成"名字（称呼）：……"。
- relations：主角和主要人物的关系现状，每条写成"名字：关系"，最多 6 条。
- open：还没解决的悬念、约定和目标，最多 6 条；已经解决的删掉。
- items：重要物品和它们在谁手里，最多 8 条。
- facts：需要长期记住的重要事实（身份揭露、承诺、伤势、秘密、重大选择，以及谁说过的关键的话，写明是谁说的），最多 12 条；保留旧的重要事实，合并重复的。
- hidden：读者还不知道、但写作时要记住的隐情，可以为空，最多 4 条。
- chapterEnd：只有当一个完整的情节段落在这段正文里落幕时（一个事件从开始到结束、一场冲突尘埃落定）才是 true；单纯换场景、时间推移、一轮对话结束都不算。
- nextChapter：chapterEnd 为 true 时，给下一章起一个 2 到 6 个字的名字；否则是空字符串。
- 除人物档案外每条 20 字以内，用简体中文，只写正文里确实发生或确实成立的事。只输出 JSON。`,
    },
    {
      role: 'user',
      content: `主角：${input.self}
其他角色：${input.cast.join('、') || '无'}
本章已写 ${input.chapterBeats} 段

【上一份状态】
${input.previous ? JSON.stringify(input.previous, null, 1) : '（还没有，这是开头）'}

【新的正文】
${input.text}`,
    },
  ]);
}

export async function extractState(input: StateInput): Promise<Extraction> {
  return parseState(await run(statePrompt(input), 1400, STATE_GRAMMAR), input.previous);
}

export function parseState(reply: string, previous: StoryState | null): Extraction {
  const raw = JSON.parse(reply) as StoryState & { chapterEnd: boolean; nextChapter: string };
  const state: StoryState = {
    time: raw.time.trim(),
    place: raw.place.trim(),
    present: [],
    people: [],
    relations: [],
    open: [],
    items: [],
    facts: [],
    hidden: [],
  };
  for (const key of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
    const list = (raw[key] as string[]).map((s) => s.trim()).filter(Boolean);
    (state[key] as string[]) = [...new Set(list)].slice(0, LIMITS[key]);
  }
  state.people = keepPeople(state.people, previous?.people ?? []);
  return { state, chapterEnd: raw.chapterEnd, nextChapter: raw.nextChapter.trim() };
}

// Who an archive entry is about: what comes before the colon, e.g. "林晚（学姐）".
const heading = (entry: string) => entry.split(/[：:]/)[0].trim();
export const personName = (entry: string) => heading(entry).replace(/[（(].*$/, '').trim();

// Nobody drops out of the archive just because the model left them out this time: earlier entries
// whose name (or alias) is missing from the new list are kept, after the new ones, within the limit.
export function keepPeople(next: string[], previous: string[]): string[] {
  const headings = next.map(heading).filter(Boolean);
  const missing = previous.filter((p) => {
    const name = personName(p);
    return name && !headings.some((h) => h.includes(name));
  });
  return [...next, ...missing].slice(0, LIMITS.people);
}

// Folds a stretch of text into the rolling 前情提要, the way SillyTavern's summary extension does.
export async function extendSynopsis(previous: string, text: string): Promise<string> {
  const prompt = chatml([
    {
      role: 'system',
      content: `你负责为一部互动小说维护"前情提要"。在已有前情提要的基础上，把新的正文补充进去，写成一份新的完整提要。
要求：
- 400 字以内，按时间顺序，写清发生了什么、人物关系怎样变化、留下了哪些悬念。
- 越早的事写得越概括，越近的事写得越具体。
- 只写正文里发生过的事，不要评论，不要预测。
- 用简体中文，只输出提要正文。`,
    },
    { role: 'user', content: `【已有前情提要】\n${previous || '（还没有）'}\n\n【新的正文】\n${text}` },
  ]);
  return (await run(prompt, 700, CHINESE_TEXT)).trim();
}

export async function summarizeChapter(name: string, text: string): Promise<string> {
  const prompt = chatml([
    {
      role: 'system',
      content: `你为互动小说的一章写回顾。200 字以内，写清这一章里发生了什么、结果如何、留下了什么。只写正文里发生过的事。用简体中文，只输出回顾正文。`,
    },
    { role: 'user', content: `章节：${name}\n\n${text}` },
  ]);
  return (await run(prompt, 400, CHINESE_TEXT)).trim();
}
