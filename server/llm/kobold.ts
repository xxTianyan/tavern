// KoboldCpp native API adapter. All model calls go through this module.
import { friendlyError } from './errors.ts';

export interface GenParams {
  maxLength?: number;
  temperature?: number;
  topP?: number;
  repPen?: number;
  // Extra KoboldCpp sampler fields (min_p, DRY, XTC…), sent as given. See PROSE_SAMPLERS.
  samplers?: Samplers;
  stop?: string[];
  // GBNF grammar that constrains the output, e.g. to valid JSON.
  grammar?: string;
  // Background work uses its own key so stopping the story never cancels it.
  background?: boolean;
  // DeepSeek only: think before answering (story prose, when the entry has it on). KoboldCpp ignores it.
  think?: boolean;
}

export interface StreamChunk {
  text: string;
  finishReason: string | null;
}

export type Samplers = Record<string, number | string[]>;

// Samplers for story prose (beats and 替我写), after SillyTavern users' usual creative-writing setup.
// Min-P cuts only the implausible tail; DRY penalises repeating a run of words from earlier text.
// Long-run tests (18 beats) settled the rest: plain temperature/top_p let a 9B model copy whole
// paragraphs from earlier beats, while temperature 1.0 with XTC drifted into nonsense (a realistic
// mystery turned supernatural). 0.8 with Min-P and DRY and no XTC stayed coherent.
// Larger models start from a warmer temperature, and data/config.json's "samplers" overrides these
// field by field (server/llm/models.ts proseSamplers).
export const PROSE_SAMPLERS: Samplers = {
  temperature: 0.8,
  top_p: 1,
  min_p: 0.05,
  rep_pen: 1.03,
  dry_multiplier: 0.8,
  dry_base: 1.75,
  dry_allowed_length: 2,
  dry_penalty_last_n: 4096,
  // DRY never matches across these, so short shared runs like a newline or a quote mark aren't punished.
  dry_sequence_breakers: ['\n', '：', '“', '”', '「', '」'],
};

const GENKEY = 'tavern';
const BACKGROUND_KEY = 'tavern-bg';

export class Kobold {
  baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async status(): Promise<{ ok: boolean; model?: string; maxContext?: number; error?: string }> {
    try {
      const signal = AbortSignal.timeout(3000);
      const [model, ctx] = await Promise.all([
        fetch(`${this.baseUrl}/api/v1/model`, { signal }).then((r) => r.json()),
        fetch(`${this.baseUrl}/api/extra/true_max_context_length`, { signal }).then((r) => r.json()),
      ]);
      return { ok: true, model: String(model.result).replace(/^koboldcpp\//, ''), maxContext: ctx.value };
    } catch (err) {
      return { ok: false, error: friendlyError(err) };
    }
  }

  private body(prompt: string, params: GenParams) {
    return JSON.stringify({
      prompt,
      max_length: params.maxLength ?? 500,
      temperature: params.temperature ?? 0.8,
      top_p: params.topP ?? 0.95,
      rep_pen: params.repPen ?? 1.05,
      ...params.samplers,
      stop_sequence: params.stop ?? [],
      grammar: params.grammar,
      genkey: params.background ? BACKGROUND_KEY : GENKEY,
    });
  }

  async generate(prompt: string, params: GenParams = {}): Promise<string> {
    const res = await fetch(`${this.baseUrl}/api/v1/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: this.body(prompt, params),
      // Long enough for a partly offloaded 27B model to reread a full prompt and write a long reply.
      signal: AbortSignal.timeout(600_000),
    });
    if (!res.ok) throw new Error(`模型服务返回 ${res.status}`);
    const data = await res.json();
    return data.results?.[0]?.text ?? '';
  }

  async *stream(prompt: string, params: GenParams = {}): AsyncGenerator<StreamChunk> {
    const res = await fetch(`${this.baseUrl}/api/extra/generate/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: this.body(prompt, params),
    });
    if (!res.ok || !res.body) throw new Error(`模型服务返回 ${res.status}`);

    const decoder = new TextDecoder();
    let buffer = '';
    for await (const bytes of res.body) {
      buffer += decoder.decode(bytes, { stream: true });
      let sep: number;
      while ((sep = buffer.indexOf('\n\n')) !== -1) {
        const event = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        for (const line of event.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const data = JSON.parse(line.slice(5));
          yield { text: data.token ?? '', finishReason: data.finish_reason ?? null };
        }
      }
    }
  }

  async abort(): Promise<void> {
    await fetch(`${this.baseUrl}/api/extra/abort`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ genkey: GENKEY }),
    }).catch(() => {});
  }
}
