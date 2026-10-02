// Writing style tags. Each tag adds one instruction to the "写作风格" part of the prompt.

export type StyleGroup = 'tone' | 'adult';

export interface StyleTag {
  key: string;
  label: string;
  group: StyleGroup;
  instruction: string;
}

export const STYLE_TAGS: StyleTag[] = [
  { key: 'literary', label: '文艺', group: 'tone', instruction: '语言讲究，意象丰富，节奏舒缓，重视留白。' },
  { key: 'light', label: '轻快', group: 'tone', instruction: '节奏明快，对白俏皮，基调轻松。' },
  { key: 'mystery', label: '悬疑', group: 'tone', instruction: '埋设线索和疑点，控制信息揭示的节奏，保持紧张感。' },
  { key: 'classical', label: '古风', group: 'tone', instruction: '用典雅的古白话，称谓、器物、礼节符合古代背景。' },
  { key: 'urban', label: '都市', group: 'tone', instruction: '写出现代都市生活的质感，对白自然口语化。' },
  { key: 'fantasy', label: '奇幻', group: 'tone', instruction: '世界里有奇幻元素，把超自然的部分写得可信、有规则。' },
  { key: 'warm', label: '温情', group: 'tone', instruction: '关注人物之间的善意和羁绊，基调温暖。' },
  { key: 'dark-humor', label: '黑色幽默', group: 'tone', instruction: '用冷静甚至荒诞的笔调写沉重的事，带一点讽刺。' },
  { key: 'stark', label: '冷峻', group: 'tone', instruction: '克制、简洁、硬朗，少用形容词，不煽情。' },
  { key: 'psychological', label: '细腻心理', group: 'tone', instruction: '深入刻画人物的内心活动和情绪的细微变化。' },

  { key: 'tension', label: '暧昧拉扯', group: 'adult', instruction: '人物之间保持暧昧的张力，用眼神、停顿和欲言又止推进关系，不急于挑明。' },
  { key: 'slow-burn', label: '慢热升温', group: 'adult', instruction: '感情循序渐进，亲密需要铺垫，随剧情自然升温。' },
  { key: 'sensual', label: '情欲', group: 'adult', instruction: '可以描写成年角色之间的情欲和亲密场景，着重氛围、情感和身体的感受。' },
  { key: 'senses', label: '感官细节', group: 'adult', instruction: '亲密场景中细致描写触感、气息、声音和温度等感官细节。' },
  { key: 'explicit', label: '露骨描写', group: 'adult', instruction: '成年角色之间的性爱场景可以直接、露骨地描写，不回避、不淡出、不用省略跳过。' },
  { key: 'forbidden', label: '禁忌恋', group: 'adult', instruction: '关系带有身份或立场上的禁忌感（例如敌对阵营、上下级、身份悬殊），着力刻画挣扎与吸引。' },
  { key: 'power', label: '支配与臣服', group: 'adult', instruction: '关系中有明确的支配与臣服张力，双方都是自愿的成年人，可以描写权力的交换。' },
];

const BY_KEY = new Map(STYLE_TAGS.map((t) => [t.key, t]));

export function styleTag(key: string): StyleTag | undefined {
  return BY_KEY.get(key);
}

// The 写作风格 section of the prompt.
export function styleInstructions(keys: string[], extra: string): string {
  const tags = keys.map(styleTag).filter((t): t is StyleTag => !!t);
  const lines = tags.map((t) => `- ${t.label}：${t.instruction}`);
  if (!tags.some((t) => t.group === 'adult')) lines.push('- 亲密场景含蓄带过。');
  if (extra.trim()) lines.push(`- ${extra.trim()}`);
  return lines.join('\n');
}
