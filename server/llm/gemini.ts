// Google's Gemini API (native generateContent), behind the same calls as the KoboldCpp adapter.
// The ChatML prompt is split back into messages (cloud.ts): the first system turn becomes the system
// instruction, assistant turns become "model" turns.
//
// Differences from DeepSeek that shape this file:
// - The newest Gemini models reject a reply started for them (a trailing model turn; SillyTavern
//   sends it as a user turn for them), so 接着写 sends what was written as a finished model turn and
//   asks in a user turn to carry on from its last character. A reply that starts by writing the end
//   of it out again has that part cut.
// - Thinking can't be turned off on Gemini 3 models, only set to a level: 直接写 and background work
//   use the lowest. Thinking counts against maxOutputTokens, so the answer's own length limit is
//   kept here, by counting what has been written.
// - JSON grammars become JSON mode with a response schema; like DeepSeek, non-streaming replies are
//   checked against the grammar (cloud.ts fits) and asked for again if they don't fit.
// - The safety filters are turned off (fiction trips them); what Google still blocks is reported.
import type { GenParams, StreamChunk } from './kobold.ts';
import { estimateTokens } from './tokens.ts';
import { fits, grammarFields, isJsonGrammar, offline as cloudOffline, toMessages } from './cloud.ts';

const offline = (err: unknown) => cloudOffline(err, 'Gemini');

export const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta';
// Only 3.8 Flash is offered (the reader's choice, 2026-10-14).
export const GEMINI_MODEL = 'gemini-3.8-flash';
const GEMINI_CONTEXT = 1_048_576;

const MAX_ATTEMPTS = 3;
// 3.8 Flash's levels are low, medium and high.
const THINK_LEVEL = 'high';
const PLAIN_LEVEL = 'low';
// Room for the thinking in maxOutputTokens, on top of the answer's own limit.
const THINKING_ROOM = { [THINK_LEVEL]: 16000, [PLAIN_LEVEL]: 4000 };
// Google's advice for Gemini 3 is to leave temperature at 1.0: lower can loop or degrade the answer.
// So background work, which asks KoboldCpp for low temperatures, gets 1.0 here; only the reader's
// own prose setting (设置's 写作参数) changes it.
const DEFAULT_TEMPERATURE = 1.0;
const MAX_STOPS = 5;
// How much of a 接着写 reply is held back to see whether it starts by repeating what was written.
const REPEAT_WINDOW = 300;
const MIN_REPEAT = 4;
const CONTINUE = '接着往下写：从上一段最后一个字后面直接接上（停在半句就把这句写完），不要重复已经写出的内容，也不要加任何说明。';

const SAFETY = ['HARASSMENT', 'HATE_SPEECH', 'SEXUALLY_EXPLICIT', 'DANGEROUS_CONTENT', 'CIVIC_INTEGRITY'].map((c) => ({
  category: `HARM_CATEGORY_${c}`,
  threshold: 'OFF',
}));
const BLOCKED = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION', 'LANGUAGE', 'OTHER']);
const blockedError = () => new Error('这段内容被 Gemini 拦截了');

// grammar.ts field rules as a response schema.
const SCHEMA: Record<string, object> = {
  age: { type: 'INTEGER' },
  list: { type: 'ARRAY', items: { type: 'STRING' } },
  bool: { type: 'BOOLEAN' },
};
function responseSchema(grammar: string) {
  const fields = grammarFields(grammar);
  const keys = fields.map(([k]) => k);
  return {
    type: 'OBJECT',
    properties: Object.fromEntries(fields.map(([k, rule]) => [k, SCHEMA[rule] ?? { type: 'STRING' }])),
    required: keys,
    propertyOrdering: keys,
  };
}

async function failure(res: Response): Promise<Error> {
  const detail = await res.text().catch(() => '');
  let error: { status?: string; message?: string; details?: { reason?: string }[] } = {};
  try {
    error = JSON.parse(detail).error ?? {};
  } catch {}
  const reason = error.details?.find((d) => d.reason)?.reason ?? '';
  const message = error.message ?? '';
  if (reason === 'API_KEY_INVALID' || /api key/i.test(message) || res.status === 401) {
    return new Error('Gemini 的 API Key 不对，请在设置里检查');
  }
  if (/location/i.test(message)) return new Error('所在地区不能使用 Gemini 接口');
  if (res.status === 403) return new Error('这个 API Key 没有使用 Gemini 的权限，请在设置里检查');
  if (res.status === 404) return new Error('Gemini 3.8 Flash 现在用不了，请稍后再试');
  if (res.status === 429) return new Error('Gemini 请求太频繁或额度用完了，请稍后再试');
  if (res.status === 400) console.error('Gemini 400:', detail.slice(0, 500));
  return new Error(`模型服务返回 ${res.status}`);
}

interface Candidate {
  content?: { parts?: { text?: string; thought?: boolean }[] };
  finishReason?: string;
}
interface Reply {
  candidates?: Candidate[];
  promptFeedback?: { blockReason?: string };
}

// The answer's text in one reply (or one streamed piece), leaving out any thoughts.
function answer(data: Reply): { text: string; finish?: string } {
  if (data.promptFeedback?.blockReason) throw blockedError();
  const c = data.candidates?.[0];
  if (c?.finishReason && BLOCKED.has(c.finishReason)) throw blockedError();
  const text = (c?.content?.parts ?? []).filter((p) => !p.thought && p.text).map((p) => p.text).join('');
  return { text, finish: c?.finishReason };
}

const finishReason = (finish?: string) => (finish === 'MAX_TOKENS' ? 'length' : finish ? 'stop' : null);

// How much of the start of a 接着写 reply writes out the end of what was there already: the longest
// tail of `written` the reply starts with.
export function repeated(written: string, reply: string): number {
  for (let k = Math.min(written.length, reply.length); k >= MIN_REPEAT; k--) {
    if (reply.startsWith(written.slice(-k))) return k;
  }
  return 0;
}

export class Gemini {
  baseUrl: string;
  apiKey: string;
  model: string;
  // Foreground requests in flight, so stopping the story can cut them off.
  private running = new Set<AbortController>();

  constructor(baseUrl: string, apiKey: string) {
    this.baseUrl = (baseUrl || GEMINI_URL).replace(/\/+$/, '');
    this.apiKey = apiKey;
    this.model = GEMINI_MODEL;
  }

  private headers() {
    return { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey };
  }

  async status(): Promise<{ ok: boolean; model?: string; maxContext?: number; error?: string }> {
    if (!this.apiKey) return { ok: false, error: '还没有填 API Key' };
    try {
      const res = await fetch(`${this.baseUrl}/models/${this.model}`, { headers: this.headers(), signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw await failure(res);
      const data = await res.json();
      return { ok: true, model: this.model, maxContext: data.inputTokenLimit ?? GEMINI_CONTEXT };
    } catch (err) {
      try {
        offline(err);
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    }
  }

  private body(prompt: string, params: GenParams) {
    const { messages, prefix } = toMessages(prompt);
    const system = messages[0]?.role === 'system' ? messages.shift()!.content : '';
    const contents: { role: string; parts: { text: string }[] }[] = [];
    const add = (role: string, text: string) => {
      // Turns in a row from the same side go in one content, as the API's examples alternate.
      const last = contents.at(-1);
      if (last?.role === role) last.parts[0].text += `\n\n${text}`;
      else contents.push({ role, parts: [{ text }] });
    };
    for (const m of messages) add(m.role === 'assistant' ? 'model' : 'user', m.content);
    if (prefix) {
      add('model', prefix);
      add('user', CONTINUE);
    }

    const level = params.think && !prefix ? THINK_LEVEL : PLAIN_LEVEL;
    const json = isJsonGrammar(params.grammar);
    const temperature = params.samplers?.temperature;
    const body = {
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      contents,
      safetySettings: SAFETY,
      generationConfig: {
        maxOutputTokens: (params.maxLength ?? 500) + THINKING_ROOM[level],
        temperature: typeof temperature === 'number' ? temperature : DEFAULT_TEMPERATURE,
        // ChatML stop markers mean nothing here.
        stopSequences: (params.stop ?? []).filter((s) => !s.startsWith('<|im_')).slice(0, MAX_STOPS),
        thinkingConfig: { thinkingLevel: level },
        ...(json ? { responseMimeType: 'application/json', responseSchema: responseSchema(params.grammar!) } : {}),
      },
    };
    return { body: JSON.stringify(body), prefix };
  }

  private track(background?: boolean) {
    const ctrl = new AbortController();
    if (!background) this.running.add(ctrl);
    return ctrl;
  }

  async generate(prompt: string, params: GenParams = {}): Promise<string> {
    let text = '';
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      text = await this.once(prompt, params);
      if (text.trim() && fits(text, params.grammar)) break;
    }
    return text;
  }

  private async once(prompt: string, params: GenParams): Promise<string> {
    const { body, prefix } = this.body(prompt, params);
    const ctrl = this.track(params.background);
    try {
      const res = await fetch(`${this.baseUrl}/models/${this.model}:generateContent`, {
        method: 'POST',
        headers: this.headers(),
        body,
        signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(600_000)]),
      });
      if (!res.ok) throw await failure(res);
      const { text } = answer(await res.json());
      return prefix ? text.slice(repeated(prefix, text)) : text;
    } catch (err) {
      offline(err);
    } finally {
      this.running.delete(ctrl);
    }
  }

  // An answer that ends with no text (all its room went on thinking) is asked for again.
  async *stream(prompt: string, params: GenParams = {}): AsyncGenerator<StreamChunk> {
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      if (yield* this.streamOnce(prompt, params)) return;
    }
  }

  // Returns whether it is finished: something was written, or the request was stopped.
  private async *streamOnce(prompt: string, params: GenParams): AsyncGenerator<StreamChunk, boolean> {
    const { body, prefix } = this.body(prompt, params);
    const limit = params.maxLength ?? 500;
    let written = '';
    // While continuing (接着写), the reply's start waits here until it's clear whether it repeats.
    let held = prefix ? '' : null;
    const ctrl = this.track(params.background);
    try {
      const res = await fetch(`${this.baseUrl}/models/${this.model}:streamGenerateContent?alt=sse`, {
        method: 'POST',
        headers: this.headers(),
        body,
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) throw await failure(res);
      const decoder = new TextDecoder();
      let buffer = '';
      let finish: string | undefined;
      for await (const bytes of res.body) {
        buffer += decoder.decode(bytes, { stream: true }).replace(/\r\n/g, '\n');
        let sep: number;
        while ((sep = buffer.indexOf('\n\n')) !== -1) {
          const event = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          for (const line of event.split('\n')) {
            if (!line.startsWith('data:')) continue;
            const piece = answer(JSON.parse(line.slice(5)));
            finish = piece.finish ?? finish;
            let text = piece.text;
            if (held !== null) {
              held += text;
              // Still possibly the end of what was written, being written out again.
              if (held.length < REPEAT_WINDOW && prefix.includes(held) && !finish) continue;
              text = held.slice(repeated(prefix, held));
              held = null;
            }
            if (!text) continue;
            // The answer's own length limit, since maxOutputTokens also covers the thinking.
            if (estimateTokens(written + text) > limit) {
              yield { text, finishReason: 'length' };
              return true;
            }
            written += text;
            yield { text, finishReason: null };
          }
        }
      }
      if (held) {
        const text = held.slice(repeated(prefix, held));
        written += text;
        if (text) yield { text, finishReason: null };
      }
      // An empty answer's end isn't passed on, so it doesn't look finished before the retry.
      if (written) yield { text: '', finishReason: finishReason(finish) };
      return !!written;
    } catch (err) {
      // Stopping on purpose ends the stream quietly, like KoboldCpp's abort.
      if (ctrl.signal.aborted) return true;
      offline(err);
    } finally {
      // Also reached when the caller breaks out of the loop: don't leave the request running.
      ctrl.abort();
      this.running.delete(ctrl);
    }
  }

  async abort(): Promise<void> {
    for (const ctrl of this.running) ctrl.abort();
    this.running.clear();
  }
}
