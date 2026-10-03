// "让 AI 写" for styles. Asked straight for "a passage in the style of X", the 9B model writes in its
// own default voice (long sentences, metaphors). It does far better in two steps: first turn the
// description into concrete writing rules, then write the passage by those rules.
import type { Pov, StyleDraft } from '../../shared/types.ts';
import { withGpu } from '../llm/gpu.ts';
import { CHINESE_TEXT, objectGrammar } from '../llm/grammar.ts';
import { kobold, proseSamplers } from '../llm/model.ts';
import { chatml, STOP } from '../llm/qwen.ts';
import { tidy, trimIncomplete } from '../story/prompt.ts';

const RULES_GRAMMAR = objectGrammar([
  ['tone', 'str'],
  ['rules', 'list'],
]);

const OUTPUT = `- tone：基调，一句话（30～60 字），说明故事的世界是什么样的、有没有超自然的东西；有修炼境界、魔法规则之类的设定时写清楚。
- rules：5～7 条具体、可以照着执行的写作要求，每条一句话：句子多长、一段几句、对白怎么写、描写写什么不写什么、要避免哪些词和写法。只写语言上的要求，不写剧情和人物。
- 用简体中文，只输出 JSON。`;

const POV_TEXT: Record<Pov, string> = {
  first: '第一人称（"我"）',
  second: '第二人称（"你"）',
  third: '第三人称',
};

function rulesText(rules: string[]): string {
  return rules
    .map((r) => r.trim().replace(/^[-·•\d.、\s]+/, ''))
    .filter(Boolean)
    .map((r) => `- ${r}`)
    .join('\n');
}

async function toneAndRules(system: string, user: string): Promise<{ tone: string; rules: string }> {
  const prompt = chatml([
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]);
  const text = await withGpu(() => kobold.generate(prompt, { maxLength: 600, temperature: 0.5, grammar: RULES_GRAMMAR, stop: STOP }));
  const r = JSON.parse(text) as { tone: string; rules: string[] };
  return { tone: r.tone.trim(), rules: rulesText(r.rules) };
}

// The tone and rules a description asks for.
function rulesFromIdea(idea: string) {
  return toneAndRules(
    `你帮用户设计小说的文风。用户会用一句话描述想要的文风，请把它翻译成具体的要求：\n${OUTPUT}`,
    `文风：${idea}`,
  );
}

// The tone and rules a passage shows.
export function describeSample(sample: string) {
  return toneAndRules(
    `你帮用户分析小说的文风。用户会给出一段范文，请总结它的文风：\n${OUTPUT}`,
    `范文：\n${sample}`,
  );
}

// A passage written by the rules.
async function writeSample(idea: string, tone: string, rules: string, pov: Pov): Promise<string> {
  const prompt = chatml([
    {
      role: 'system',
      content: `你是一位擅长模仿各种文风的小说作者。请按下面的要求写一段原创范文，供另一个写作模型模仿语言风格。

基调：${tone}

写作要求：
${rules}

另外：
- 用${POV_TEXT[pov]}叙述。
- 300～500 字，只写一个小场面，在一个有余味的地方结束。
- 场面要普通：不要写恋爱对象，不要出现宝物、秘籍、神秘身世这类会被当成剧情照搬的东西。
- 所有人物都是成年人。用简体中文，不用标题和任何符号标记，只输出范文本身。`,
    },
    { role: 'user', content: `文风：${idea}` },
  ]);
  const text = await withGpu(() =>
    kobold.generate(prompt, { maxLength: 900, samplers: proseSamplers, grammar: CHINESE_TEXT, stop: STOP }),
  );
  return tidy(trimIncomplete(text));
}

export async function draftStyle(idea: string, pov: Pov): Promise<StyleDraft> {
  const { tone, rules } = await rulesFromIdea(idea);
  const sample = await writeSample(idea, tone, rules, pov);
  return { tone, rules, sample };
}
