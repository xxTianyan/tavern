// 写完自检: once a beat is written, the model reads it against the story so far and the people
// archive, and lists contradictions (an identity or fact changed, someone knowing what they never
// learned, a line stepping out of the story). Only then is the beat revised, to fix just those; the
// first draft stays as the previous version. Prompted by a made-up character whose identity
// changed halfway through a DeepSeek story (2026-10-04); like Re3's edit step for long stories.
import { objectGrammar } from '../llm/grammar.ts';
import { kobold } from '../llm/model.ts';
import { isCloud } from '../llm/models.ts';
import { chatml, STOP } from '../llm/qwen.ts';
import { estimateTokens } from '../llm/tokens.ts';
import type { Beat, StoryDetail, StoryState } from '../../shared/types.ts';
import { parseInput } from '../../shared/input.ts';
import { beatText, inputText, protagonistLine } from './prompt.ts';

const CHECK_GRAMMAR = objectGrammar([['problems', 'list']]);
// Earlier text the check reads. A partly offloaded 27B reads prompts slowly, so local models get less.
const LOCAL_CONTEXT = 8000;
const CLOUD_CONTEXT = 30000;
// A beat seldom has more than a couple of real contradictions; past this the model is nitpicking.
const MAX_PROBLEMS = 4;

function earlier(story: StoryDetail, beat: Beat, budget: number): string {
  const out: string[] = [];
  let used = 0;
  for (const b of story.beats.filter((x) => x.seq < beat.seq).reverse()) {
    const text = beatText(story, b);
    used += estimateTokens(text);
    if (used > budget && out.length > 0) break;
    if (text) out.unshift(text);
  }
  return out.join('\n\n');
}

function checkPrompt(story: StoryDetail, beat: Beat, state: StoryState | null, budget: number): string {
  // The reader's input right before the beat, directions included (beatText leaves them out).
  const last = story.beats.filter((b) => b.seq < beat.seq).at(-1);
  const input = last?.author === 'user' ? inputText(story, last.text) : '';
  const known = [
    state?.people.length && `人物档案：\n${state.people.map((p) => `- ${p}`).join('\n')}`,
    state?.facts.length && `要记住的事实：\n${state.facts.map((f) => `- ${f}`).join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  return chatml([
    {
      role: 'system',
      content: `你是一部互动小说的编辑。读【前文】，再读【新的一段】，找出新的一段里和前文矛盾的地方。只找这几类：
- 和前文写定的事不符：人物的名字、身份、年级、职业、相互关系，时间、地点，谁说过什么话、做过什么事。
- 人物知道了自己没见过、没听过、也没人告诉过的事。
- 跳出故事的话，比如提到范文、设定、另一个故事。
例外：【读者这次的输入】里要求发生的事、要求的改变，新的一段照着写了，就不是矛盾，一律不报——哪怕它推翻了前文，那是读者想要的改动。
要求：
- problems 是字符串列表，每条一句话，写成：「新的一段里的原话」和前文的哪里冲突。原话照抄，不要改写。60 字以内，最多 ${MAX_PROBLEMS} 条。
- 只报确定的矛盾，拿不准就不报。前文没提过的新细节不算矛盾。人物故意改口、开玩笑、撒谎、玩文字游戏是情节，不算矛盾。不评文笔、不评情节好坏。
- 没有矛盾就输出空列表。用简体中文，只输出 JSON。`,
    },
    {
      role: 'user',
      content: [
        `主角：${protagonistLine(story)}`,
        known,
        `【前文】\n${earlier(story, beat, budget) || '（没有，这是开头）'}`,
        input && `【读者这次的输入】（照着它写的内容不算矛盾）\n${input}`,
        `【新的一段】\n${beat.text}`,
      ]
        .filter(Boolean)
        .join('\n\n'),
    },
  ]);
}

const plain = (text: string) => text.replace(/[\s\p{P}\p{S}]/gu, '');

// Whether what a problem quotes from the beat is really there. 9B made up lines ("我是计算机学院的")
// the beat never had; a problem resting on a misquote is dropped. Problems without a quote stay.
function quotesBeat(problem: string, beat: string): boolean {
  const quote = problem.match(/[「“‘'"]([^」”’'"]{2,})[」”’'"]/)?.[1];
  if (!quote) return true;
  const text = plain(beat);
  return quote
    .split(/…+|\.{3,}/)
    .map(plain)
    .filter((piece) => piece.length >= 2)
    .every((piece) => text.includes(piece));
}

// The contradictions found in `beat`, none when it reads true to the story so far. A beat answering a
// reader's direction ("（让周砚说自己还是社长）") isn't checked: the reader is steering, and even when
// told so, DeepSeek undid what the direction asked for one time in three (2026-10-04).
export async function findProblems(story: StoryDetail, beat: Beat, state: StoryState | null): Promise<string[]> {
  const last = story.beats.filter((b) => b.seq < beat.seq).at(-1);
  if (last?.author === 'user' && parseInput(last.text).some((p) => p.kind === 'direct')) return [];
  const reply = await kobold.generate((a) => checkPrompt(story, beat, state, isCloud(a.entry) ? CLOUD_CONTEXT : LOCAL_CONTEXT), {
    maxLength: 400,
    temperature: 0.2,
    grammar: CHECK_GRAMMAR,
    stop: STOP,
  });
  try {
    const list = (JSON.parse(reply) as { problems: unknown }).problems;
    if (!Array.isArray(list)) return [];
    // DeepSeek sometimes writes each item as {quote, conflict} instead of a sentence.
    return list
      .map((p) => (typeof p === 'string' ? p : p && typeof p === 'object' ? Object.values(p).filter((v) => typeof v === 'string').join('：') : ''))
      .map((p) => p.trim())
      .filter((p) => p && quotesBeat(p, beat.text))
      .slice(0, MAX_PROBLEMS);
  } catch {
    return [];
  }
}

// A revision is used only if it still looks like the beat: not empty or cut down to a fraction.
export const usableRevision = (draft: string, revised: string) => revised.length >= draft.length * 0.5;
