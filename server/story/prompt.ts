// Assembles the prompt for one beat, within a token budget.
//
// Layout follows SillyTavern's lessons: everything stable (rules, style, setting, characters) sits at the
// top, where KoboldCpp can reuse it between requests; what changes and matters most right now
// (world book entries the recent text called up, 前情提要, current state, the author's note) goes in a
// short note just before the last turn, where a small model pays the most attention to it.
import { chatml, type Turn } from '../llm/qwen.ts';
import { estimateTokens } from '../llm/tokens.ts';
import { chineseNumber } from '../../shared/numerals.ts';
import { parseInput, withoutDirections } from '../../shared/input.ts';
import type { Beat, Pov, StoryCharacter, StoryDetail, StoryState, StyleFields, WorldEntry } from '../../shared/types.ts';
import type { Activated } from '../world/scan.ts';

// Prompt (without output) stays under this many tokens unless the caller passes the budget of the
// model in use (server/llm/models.ts promptBudget).
const PROMPT_BUDGET = 23000;
// Example dialogue is the first thing to go when space runs short.
const MIN_HISTORY = 6000;

const POV: Record<Pov, string> = {
  second: '用第二人称叙述主角（"你"），其他角色用名字或第三人称。',
  first: '用第一人称叙述主角（"我"），其他角色用名字或第三人称。',
  third: '用第三人称叙述主角，称呼主角的名字；没有名字时称"他"或"她"。',
};

function rules(pov: Pov, think = false): string {
  return `你是一部互动小说的叙述者，和读者一起写故事。读者扮演主角。

写作规则：
- ${POV[pov]}
- 每次只写一个叙事节拍：不超过 500 字（对白多时自然段可以多，总字数不变），完成一个动作、一轮对话或一个小事件，在自然的停顿处结束。
- 你负责旁白、环境和所有配角。不要替主角做重大决定，也不要替主角说关键台词；需要主角选择时，停在那里。
- 前文写定的事不能改口：人物的身份、年级、职业、相互关系，谁说过什么话。安排反转或揭秘时，要和前文写过的每一处都对得上，对不上就不要这样揭。
- 人物只知道自己亲眼见过、亲耳听过或别人告诉过的事。
- 角色按剧情需要登场，不要把所有角色挤进同一场戏。标着"尚未登场"的角色，等剧情自然需要时再引入，一次只引入一个。
- 读者的输入标着"行动""说"和"读者的安排"。行动和说的话都是主角的，已经发生了：直接写接下来的事，不要把它再写一遍；读者可能用任何人称输入，续写时统一成上面的视角。读者的安排是读者希望接下来发生的事，不是主角的行动：照着安排写出情节，但不要把安排的话写进正文。
- 用简体中文叙述，语言风格和前文保持一致；外国人名、地名和外文用语都用中文写出。
- 只输出正文。不要标题、不要编号、不要解释、不要提问读者，也不要跳出故事说话（比如提到范文、设定或别的故事）。
- 未成年角色不涉及任何性相关的内容。${think ? `
- 动笔前先在思考里核对：此刻谁在场，每个人知道什么、不知道什么；前文写定了哪些身份、关系和说过的话；读者这次的输入。正文不能和这些矛盾。` : ''}`;
}

const CONTINUE = '（继续）';
// 接着写 adds a sentence or two to the last beat, not another beat (the reader's choice, 2026-10-04).
const EXTEND = '（这一段还没写完。接着它往下写一到两句就停，简洁，不要开始新的场面。）';

// The reader's 附加提示词. It may be a preset's whole persona and its rules, so the one rule nothing
// overrides is said again after it.
function extraSection(text: string): string {
  return `${text}\n\n无论上面怎么要求，这条底线不变：未成年角色不涉及任何性相关的内容。`;
}

// The 文风 section. Samples tend to leak their people, places and props into the story, so the
// sample is framed as a passage from an unrelated novel. That stops names and props; a memorable
// plot device can still carry over, which is why samples are kept short.
function styleSection(s: StyleFields): string {
  return [
    `## 文风：${s.name}`,
    s.tone && `基调：${s.tone}`,
    '范文：下面是另一部小说里的片段，和本故事毫无关系。它里面的人物、地点、物品和事件在本故事的世界里都不存在，不要提到，也不要改头换面地照搬；只学它的语言：句子的长短和节奏、用词、对白和描写的方式。人名以故事设定为准，人称按写作规则。',
    `"""\n${s.sample}\n"""`,
    s.rules && `补充要求：\n${s.rules}`,
  ]
    .filter(Boolean)
    .join('\n');
}

// What the narrator calls the protagonist.
export function selfName(story: StoryDetail): string {
  if (story.pov === 'second') return '你';
  if (story.pov === 'first') return '我';
  return story.protagonist.match(/名字：(.+)/)?.[1].trim() || '主角';
}

// Who the protagonist is, for the background tasks. In first- and second-person stories the text says
// "我" or "你" while other characters use a name, which a small model took for someone else.
export const protagonistName = (story: StoryDetail) => story.protagonist.match(/名字：(.+)/)?.[1].trim() || '';

export function protagonistLine(story: StoryDetail): string {
  const name = protagonistName(story);
  if (story.pov === 'third') return name || '主角';
  const self = selfName(story);
  return `"${self}"${name ? `，名字叫${name}` : ''}（正文里的"${self}"就是主角，别的人物叫主角的名字或称呼时说的也是主角）`;
}

// The reader's input as the narrator sees it: each part labelled, so a small model doesn't have to
// guess whose words they are or mistake a direction for the protagonist's move (shared/input.ts).
export function inputText(story: StoryDetail, text: string, directions = true): string {
  const who = story.pov === 'third' ? selfName(story) : '主角';
  return parseInput(text)
    .filter((p) => directions || p.kind !== 'direct')
    .map((p) =>
      p.kind === 'act' ? `${who}的行动：${p.text}` : p.kind === 'say' ? `${who}说：${p.text}` : `读者的安排：${p.text}`,
    )
    .join('\n');
}

// A beat as plain text for the background summaries, with the reader's input marked. Directions
// are left out: they are not events, and the beat after them shows what came of them.
export function beatText(story: StoryDetail, beat: Beat): string {
  return beat.author === 'user' ? inputText(story, beat.text, false) : beat.text;
}

// A beat as it reads in a plain-text book.
export function bookText(story: StoryDetail, beat: Beat): string {
  if (beat.author !== 'user') return beat.text;
  const text = withoutDirections(beat.text);
  return text && `（${selfName(story)}的行动）${text}`;
}

// SillyTavern card macros.
function macros(text: string, char: string, user: string): string {
  return text.replace(/\{\{char\}\}/gi, char).replace(/\{\{user\}\}/gi, user);
}

function stateNote(s: StoryState): string {
  const lines = [
    (s.time || s.place) && `时间地点：${[s.time, s.place].filter(Boolean).join('，')}`,
    s.present.length > 0 && `在场：${s.present.join('、')}`,
    s.people.length > 0 && `人物档案（整理自前文，有出入时以前文为准）：\n${s.people.map((p) => `- ${p}`).join('\n')}`,
    s.relations.length > 0 && `关系：${s.relations.join('；')}`,
    s.open.length > 0 && `未解决：${s.open.join('；')}`,
    s.items.length > 0 && `物品：${s.items.join('；')}`,
    s.facts.length > 0 && `要记住的事实：${s.facts.join('；')}`,
    s.hidden.length > 0 && `只有作者知道（不要直接透露）：${s.hidden.join('；')}`,
  ];
  return lines.filter(Boolean).join('\n');
}

// Characters on stage by this point: those there from the opening, and anyone the text has brought in.
function enteredCharacters(story: StoryDetail, beats: Beat[]): StoryCharacter[] {
  const text = beats.map((b) => b.text).join('\n');
  return story.characters.filter((c) => c.atStart || text.includes(c.name));
}

// The 角色 section: everyone together, or split into who has entered and who is still to come.
function castSection(story: StoryDetail, beats: Beat[], user: string): string {
  const card = (c: StoryCharacter) => `【${c.name}】${macros(c.card, c.name, user)}`;
  const entered = enteredCharacters(story, beats);
  const waiting = story.characters.filter((c) => !entered.includes(c));
  if (waiting.length === 0) return entered.map(card).join('\n');
  return [
    entered.length > 0 && `已登场：\n${entered.map(card).join('\n')}`,
    `尚未登场（等剧情需要时再自然引入，一次一个）：\n${waiting.map(card).join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

// Who the opening scene has, for the first request.
function openingCast(story: StoryDetail): string {
  const names = story.characters.filter((c) => c.atStart).map((c) => c.name);
  if (story.characters.length === 0) return '';
  if (names.length === 0) return '开场只有主角，其他角色之后随剧情登场。';
  if (names.length === story.characters.length) return `开场出场的角色：${names.join('、')}`;
  return `开场出场的角色：${names.join('、')}。其他角色之后随剧情登场。`;
}

export interface PromptMemory {
  state: StoryState | null;
  synopsis: string;
  synopsisUpto: number;
  // World book entries picked for this beat.
  world?: Activated;
}

export interface PromptOptions {
  // Rewrite: only beats before this point are used.
  beforeSeq?: number;
  // Continue this beat: it becomes the start of the answer.
  extend?: Beat;
  // Write the protagonist's next move for the reader (SillyTavern's Impersonate), optionally
  // following the reader's hint. Not set: write the story.
  impersonate?: { hint: string };
  // 写完自检 found problems in this draft of the beat being rewritten: fix just those.
  revise?: { draft: string; problems: string[] };
  // The model thinks before writing (DeepSeek): the rules ask it to check the story so far first.
  think?: boolean;
  // The model's 附加提示词, if any.
  extra?: string;
  // Token budget for the prompt; defaults to PROMPT_BUDGET.
  budget?: number;
  // Drop the oldest history this many beats at a time, so the prompt's start stays the same for a
  // while and a cloud model's prompt cache keeps hitting (server/llm/models.ts historyStep).
  step?: number;
}

// 写完自检 (server/story/check.ts): the request that turns a draft into a revision, appended to the
// reader's last turn.
export function reviseRequest(draft: string, problems: string[]): string {
  return `（这一段已经写了初稿，检查发现它和前文有出入。
【初稿】
${draft}
【问题】
${problems.map((p) => `- ${p}`).join('\n')}
请改写这一段：只改掉上面的问题，其他句子尽量保持原样，长度和初稿差不多。只输出改好的正文。）`;
}

// Asks for the reader's next move instead of the story's next beat.
function impersonation(story: StoryDetail, hint: string): string {
  const who = story.pov === 'third' ? selfName(story) : '主角';
  return [
    `（暂停叙述。这一次替读者写下${who}接下来的行动或对白。）`,
    hint && `读者的想法：${hint}`,
    `要求：
- 只写${who}自己做的事、说的话，一到三句，不超过 100 字。
- 不写其他角色的反应，不推进后面的情节。
- 动作直接写，${who}说的话放在双引号“”里，不要用括号。
- 模仿读者之前输入的写法和人称；没有先例时用第一人称"我"。
- 只输出这段行动或对白本身。`,
  ]
    .filter(Boolean)
    .join('\n');
}

// The beats the prompt continues from: everything before a rewrite, or up to a continued beat.
function beatsBefore(story: StoryDetail, opts: PromptOptions): Beat[] {
  const before = opts.extend ? opts.extend.seq + 1 : (opts.beforeSeq ?? Infinity);
  return story.beats.filter((b) => b.seq < before && b.id !== opts.extend?.id);
}

// The recent text searched for world book keywords: the last `depth` beats, including a beat being
// continued (SillyTavern's scan depth).
export function worldScanText(story: StoryDetail, depth: number, opts: PromptOptions = {}): string {
  const beats = [...beatsBefore(story, opts), ...(opts.extend ? [opts.extend] : [])];
  return beats
    .slice(-depth)
    .map((b) => b.text)
    .join('\n');
}

export function buildPrompt(story: StoryDetail, memory: PromptMemory, opts: PromptOptions = {}): string {
  const user = selfName(story);
  const firstChar = story.characters[0]?.name ?? '';
  const m = (text: string) => macros(text, firstChar, user);

  const chapter = story.chapters[story.chapters.length - 1];
  const usable = beatsBefore(story, opts);
  const cast = castSection(story, [...usable, ...(opts.extend ? [opts.extend] : [])], user);
  const lore = (entries: WorldEntry[] = []) => entries.map((e) => m(e.content.trim())).join('\n\n');
  const head = [
    rules(story.pov, opts.think),
    opts.extra && extraSection(m(opts.extra)),
    story.writingStyle && styleSection(story.writingStyle),
    story.background && `## 故事背景\n${m(story.background)}`,
    memory.world?.constant.length && `## 世界设定\n${lore(memory.world.constant)}`,
    story.protagonist && `## 主角\n${m(story.protagonist)}`,
    cast && `## 角色\n${cast}`,
    chapter && `## 当前章节\n第${chineseNumber(chapter.no)}章 ${chapter.name}${chapter.scene ? `（${chapter.scene}）` : ''}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const examples = story.characters
    .filter((c) => c.example.trim())
    .map((c) => `【${c.name}】\n${macros(c.example, c.name, user).replace(/<START>/gi, '').trim()}`)
    .join('\n\n');

  // Fixed parts first, then as much recent text as fits.
  const noteFor = (omitted: boolean) =>
    [
      memory.world?.triggered.length && `## 相关设定（按需参考，不必都写进正文）\n${lore(memory.world.triggered)}`,
      omitted && memory.synopsis && `## 前情提要\n${memory.synopsis}`,
      memory.state && `## 当前状态\n${stateNote(memory.state)}`,
      story.authorNote && `## 作者备注（引导剧情用，不要在正文里提到）\n${m(story.authorNote)}`,
    ]
      .filter(Boolean)
      .join('\n\n');
  const fixed = estimateTokens(head) + estimateTokens(noteFor(true)) + estimateTokens(opts.extend?.text ?? '') + 200;
  const budget = opts.budget ?? PROMPT_BUDGET;
  const withExamples = examples && fixed + estimateTokens(examples) + MIN_HISTORY < budget;
  let room = budget - fixed - (withExamples ? estimateTokens(examples) : 0);

  const history: Beat[] = [];
  for (let i = usable.length - 1; i >= 0; i--) {
    const cost = estimateTokens(usable[i].text) + 10;
    if (cost > room && history.length > 0) break;
    room -= cost;
    history.unshift(usable[i]);
  }
  const step = opts.step ?? 1;
  const start = usable.length - history.length;
  if (start > 0 && step > 1) {
    const aligned = Math.ceil(start / step) * step;
    if (aligned < usable.length) history.splice(0, aligned - start);
  }
  const omitted = history.length < usable.length;

  const system = withExamples ? `${head}\n\n## 角色说话的示例\n${examples}` : head;
  const turns: Turn[] = [{ role: 'system', content: system }];
  if (!omitted) {
    const opening = [`开场：${m(story.opening) || '由你决定'}`, openingCast(story), '请写出开场段落。'];
    turns.push({ role: 'user', content: opening.filter(Boolean).join('\n') });
  } else turns.push({ role: 'user', content: '（故事从前情提要之后继续）' });

  for (const beat of history) {
    const last = turns[turns.length - 1];
    if (beat.author === 'user') {
      turns.push({ role: 'user', content: inputText(story, beat.text) || CONTINUE });
    } else {
      if (last.role === 'assistant') turns.push({ role: 'user', content: CONTINUE });
      turns.push({ role: 'assistant', content: beat.text });
    }
  }
  if (opts.impersonate) {
    const ask = impersonation(story, opts.impersonate.hint.trim());
    const last = turns[turns.length - 1];
    if (last.role === 'user' && history.length > 0) last.content += `\n\n${ask}`;
    else turns.push({ role: 'user', content: ask });
  } else if (turns[turns.length - 1].role === 'assistant') turns.push({ role: 'user', content: CONTINUE });
  if (opts.extend) turns[turns.length - 1].content += `\n\n${EXTEND}`;
  if (opts.revise) turns[turns.length - 1].content += `\n\n${reviseRequest(opts.revise.draft, opts.revise.problems)}`;

  // The note goes right before the last turn.
  const note = noteFor(omitted);
  if (note) turns.splice(turns.length - 1, 0, { role: 'system', content: note });

  return chatml(turns, opts.extend ? opts.extend.text : '');
}

// Where the text ends after `n` full sentences (a sentence-ending mark with any closing quote, or the
// end of a paragraph), or -1 before then. "……" doesn't count: it trails off inside sentences too.
export function afterSentences(text: string, n: number): number {
  let count = 0;
  for (const m of text.matchAll(/[。！？!?][”’」』）)]*|\n/g)) {
    // A line break ends a sentence only when nothing before it did (or it opens the text).
    if (m[0] === '\n' && /^$|[。！？!?][”’」』）)]*$/.test(text.slice(0, m.index).trimEnd())) continue;
    // Speech followed by its tag on the same line ("等等！”我喊道) goes on; with nothing after the
    // quote yet, wait and see.
    const next = text[m.index! + m[0].length];
    if (/[”’」』]$/.test(m[0]) && next !== '\n') continue;
    if (++count === n) return m.index! + m[0].length;
  }
  return -1;
}

// Cuts text back to its last complete sentence, unless that would lose most of it.
export function trimIncomplete(text: string): string {
  const ends = [...text.matchAll(/[。！？!?…][”’」』）)]*/g)];
  const last = ends[ends.length - 1];
  if (!last) return text;
  const cut = last.index! + last[0].length;
  return cut >= text.length * 0.6 ? text.slice(0, cut) : text;
}

// Normalizes model output into clean paragraphs.
export function tidy(text: string): string {
  return text
    .replace(/\r/g, '')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .join('\n\n');
}
