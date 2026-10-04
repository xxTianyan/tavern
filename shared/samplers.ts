// The prose samplers the reader can set per model in 设置, with the ranges they are held to and what
// each one does. Ranges come from SillyTavern's docs, the DRY and Min-P authors' advice and our own
// tests (TECH_DESIGN.md §4.4.3). DeepSeek takes only temperature, and only when it isn't thinking.

export type SamplerKey = 'temperature' | 'min_p' | 'dry_multiplier' | 'rep_pen';

export interface SamplerParam {
  key: SamplerKey;
  name: string;
  hint: string;
  min: number;
  max: number;
  step: number;
}

const TEMPERATURE: Omit<SamplerParam, 'max'> = {
  key: 'temperature',
  name: '温度',
  hint: '越高用词越大胆多变，太高会跑题、写出不通的句子；越低越稳，太低容易重复。',
  min: 0.5,
  step: 0.05,
};

export const LOCAL_SAMPLERS: SamplerParam[] = [
  { ...TEMPERATURE, max: 1.3 },
  {
    key: 'min_p',
    name: 'Min-P',
    hint: '剪掉明显离谱的词。调高更保守，调低更放得开；0 为关闭。',
    min: 0,
    max: 0.2,
    step: 0.01,
  },
  {
    key: 'dry_multiplier',
    name: 'DRY 强度',
    hint: '防止照抄前文的整句整段、每段同样的开头。0 为关闭；太高连人名都会避开。',
    min: 0,
    max: 2,
    step: 0.1,
  },
  {
    key: 'rep_pen',
    name: '重复惩罚',
    hint: '压低用过的字词再次出现。1 为关闭；调高句子会变别扭。',
    min: 1,
    max: 1.1,
    step: 0.01,
  },
];

// DeepSeek fell into word salad at 1.3 within three beats (2026-10-04).
export const CLOUD_SAMPLERS: SamplerParam[] = [{ ...TEMPERATURE, max: 1.2 }];

export const samplerParams = (cloud: boolean) => (cloud ? CLOUD_SAMPLERS : LOCAL_SAMPLERS);

// Keeps only known settings, each within its range and on its step.
export function cleanSamplers(cloud: boolean, raw: unknown): Partial<Record<SamplerKey, number>> {
  const out: Partial<Record<SamplerKey, number>> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const p of samplerParams(cloud)) {
    const v = (raw as Record<string, unknown>)[p.key];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const stepped = Math.round((v - p.min) / p.step) * p.step + p.min;
    out[p.key] = Number(Math.min(p.max, Math.max(p.min, stepped)).toFixed(2));
  }
  return out;
}
