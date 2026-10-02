// Model-backed helpers for characters: brainstorm candidates and write the condensed version.
import { describe } from '../../shared/stcard.ts';
import type { CharacterCandidate, CharacterFields, CharacterKind } from '../../shared/types.ts';
import { withGpu } from '../llm/gpu.ts';
import { kobold } from '../llm/model.ts';
import { chatml, STOP } from '../llm/qwen.ts';

const str = '"\\"" ([^"\\\\\\n] | "\\\\" ["\\\\/nt])* "\\""';
const key = (name: string) => `"\\"${name}\\":" ws str`;
// Ages are limited to 20-99 so every candidate is an adult.
// Gender is free-form but must be written in Chinese characters (女、男、不详……).
const CANDIDATE_GRAMMAR = `root ::= "{" ws ${key('name')} "," ws "\\"gender\\":" ws gender "," ws "\\"age\\":" ws age "," ws ${[
  'summary',
  'appearance',
  'personality',
  'speech',
  'background',
]
  .map(key)
  .join(' "," ws ')} ws "}"
str ::= ${str}
age ::= [2-9] [0-9]
gender ::= "\\"" [一-鿿]{1,6} "\\""
ws ::= [ \\t\\n]*`;

export async function brainstorm(idea: string, kind: CharacterKind, avoid: string[]): Promise<CharacterCandidate> {
  const who = kind === 'persona' ? '读者在故事里扮演的主角' : '互动小说里的配角';
  const system = `你是角色设计师，为中文互动小说设计原创角色（${who}）。
要求：
- 角色必须是成年人，年龄 20 岁以上。
- 默认用中文名字；只有描述明确是外国背景时才用外文名。
- gender：用中文写，例如"女""男"。
- summary：一句话简介，30 字以内。
- appearance：外貌，60 字以内。
- personality：性格，60 字以内，要有矛盾和层次。
- speech：说话方式，语气、习惯用语，40 字以内。
- background：经历和现状，120 字以内，留一个可以展开故事的钩子。
- 只输出 JSON。`;
  const avoidText = avoid.length ? `\n\n已经有这些构思。新角色仍然要符合上面的描述，但换一个名字，并在性格、经历和外貌上和它们明显不同：\n${avoid.join('\n')}` : '';
  const prompt = chatml([
    { role: 'system', content: system },
    { role: 'user', content: `描述：${idea}${avoidText}` },
  ]);
  const text = await withGpu(() =>
    kobold.generate(prompt, { maxLength: 700, temperature: 1.0, topP: 0.95, grammar: CANDIDATE_GRAMMAR, stop: STOP }),
  );
  const c = JSON.parse(text) as CharacterCandidate;
  if (!(c.age >= 18)) throw new Error('生成的角色不是成年人');
  return { ...c, gender: chineseGender(c.gender) };
}

const GENDER_WORDS: Record<string, string> = { female: '女', woman: '女', f: '女', male: '男', man: '男', m: '男' };

export function chineseGender(g: string): string {
  return GENDER_WORDS[g.trim().toLowerCase()] ?? g.trim();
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
- 300 字以内，用短句分行写：身份、外貌、性格、说话方式、关键经历、和他人的关系。
- 保留会影响剧情和言行的细节，删掉重复和修饰。
- 把 {{char}} 换成角色名字，{{user}} 换成"主角"。
- 只输出精简版正文。`,
    },
    { role: 'user', content: `角色：${f.name}\n\n${fullText(f)}` },
  ]);
  const text = await withGpu(() => kobold.generate(prompt, { maxLength: 600, temperature: 0.4, stop: STOP }));
  return text.trim();
}
