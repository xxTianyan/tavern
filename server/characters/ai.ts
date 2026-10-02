// Model-backed helpers for characters: brainstorm candidates, condense long cards, translate cards.
import { describe, emptyFields } from '../../shared/stcard.ts';
import type { CharacterCandidate, CharacterFields, CharacterKind } from '../../shared/types.ts';
import { withGpu } from '../llm/gpu.ts';
import { CHINESE_TEXT, objectGrammar } from '../llm/grammar.ts';
import { kobold } from '../llm/model.ts';
import { chatml, STOP } from '../llm/qwen.ts';

const CANDIDATE_GRAMMAR = objectGrammar([
  ['name', 'str'],
  ['gender', 'gender'],
  ['age', 'age'],
  ['summary', 'str'],
  ['appearance', 'str'],
  ['personality', 'str'],
  ['speech', 'str'],
  ['background', 'str'],
]);

export async function brainstorm(idea: string, kind: CharacterKind, avoid: string[]): Promise<CharacterCandidate> {
  const who = kind === 'persona' ? '读者在故事里扮演的主角' : '互动小说里的配角';
  const system = `你是角色设计师，为中文互动小说设计原创角色（${who}）。
要求：
- 角色必须是成年人，年龄 20 岁以上。
- 所有字段都用简体中文。外国背景的角色用通行的中文音译名。
- gender：例如"女""男"。
- summary：一句话简介，30 字以内。
- appearance：外貌，60 字以内。
- personality：性格，60 字以内，要有矛盾和层次。
- speech：说话方式，语气、习惯用语，40 字以内。
- background：经历和现状，120 字以内，留一个可以展开故事的钩子。
- 只输出 JSON。`;
  const avoidText = avoid.length
    ? `\n\n已经有这些构思。新角色仍然要符合上面的描述，但换一个名字，并在性格、经历和外貌上和它们明显不同：\n${avoid.join('\n')}`
    : '';
  const prompt = chatml([
    { role: 'system', content: system },
    { role: 'user', content: `描述：${idea}${avoidText}` },
  ]);
  const text = await withGpu(() =>
    kobold.generate(prompt, { maxLength: 700, temperature: 1.0, topP: 0.95, grammar: CANDIDATE_GRAMMAR, stop: STOP }),
  );
  const c = JSON.parse(text) as CharacterCandidate;
  if (!(c.age >= 18)) throw new Error('生成的角色不是成年人');
  return c;
}

// Cards longer than this get a condensed version for the model.
export const BRIEF_THRESHOLD = 500;

export function fullText(f: CharacterFields): string {
  return [f.summary && `简介：${f.summary}`, f.personality && `性格：${f.personality}`, describe(f), f.scenario && `场景：${f.scenario}`]
    .filter(Boolean)
    .join('\n');
}

export async function condense(f: CharacterFields): Promise<string> {
  const prompt = chatml([
    {
      role: 'system',
      content: `你负责把角色设定压缩成给小说作者看的精简版。
要求：
- 用简体中文，300 字以内，用短句分行写：身份、外貌、性格、说话方式、关键经历、和他人的关系。
- 原文是外文时，翻译成中文；人名地名用通行的中文音译。
- 保留会影响剧情和言行的细节，删掉重复和修饰。
- 把 {{char}} 换成角色名字，{{user}} 换成"主角"。
- 只输出精简版正文。`,
    },
    { role: 'user', content: `角色：${f.name}\n\n${fullText(f)}` },
  ]);
  const text = await withGpu(() =>
    kobold.generate(prompt, { maxLength: 600, temperature: 0.4, grammar: CHINESE_TEXT, stop: STOP }),
  );
  return text.trim();
}

const FIELD_KEYS = Object.keys(emptyFields()) as (keyof CharacterFields)[];
const TRANSLATE_GRAMMAR = objectGrammar(FIELD_KEYS.map((k) => [k, 'str']));

// Translates every field of a card into Chinese, keeping the card placeholders.
export async function translate(f: CharacterFields): Promise<CharacterFields> {
  const prompt = chatml([
    {
      role: 'system',
      content: `你是翻译，把角色卡的每个字段翻译成自然流畅的简体中文。
要求：
- 意思完整，不删减、不添加；语气和文风贴近原文。
- 人名、地名用通行的中文音译，同一个名字前后译法一致。
- {{char}}、{{user}}、<START> 原样保留。
- 空字段保持为空字符串。
- 只输出 JSON，字段名不变。`,
    },
    { role: 'user', content: JSON.stringify(f, null, 1) },
  ]);
  const budget = Math.min(4000, Math.ceil(JSON.stringify(f).length * 1.2) + 200);
  const text = await withGpu(() =>
    kobold.generate(prompt, { maxLength: budget, temperature: 0.3, grammar: TRANSLATE_GRAMMAR, stop: STOP }),
  );
  return { ...emptyFields(), ...JSON.parse(text) };
}
