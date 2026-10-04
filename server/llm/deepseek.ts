// DeepSeek's cloud API (OpenAI-style chat completions), behind the same calls as the KoboldCpp
// adapter. Callers build Qwen ChatML text; it is split back into messages here, and the text after
// the empty think block becomes an assistant prefix (DeepSeek's chat prefix completion).
//
// What KoboldCpp does with a GBNF grammar is done here by checking: JSON grammars turn on JSON mode
// and the reply must parse with every key the grammar names; grammars from grammar.ts also forbid
// Latin letters, so a reply that has them is asked for again (non-streaming calls only).
import type { GenParams, StreamChunk } from './kobold.ts';
import { friendlyError } from './errors.ts';

export const DEEPSEEK_URL = 'https://api.deepseek.com';
// Only Flash is offered (the reader's choice, 2026-10-04); entries saved with Pro use it too.
export const DEEPSEEK_MODEL = 'deepseek-flash';
export const DEEPSEEK_CONTEXT = 1_000_000;

interface Message {
  role: 'system' | 'user' | 'assistant';
  content: string;
  prefix?: boolean;
}

const TURN = /<\|im_start\|>(system|user|assistant)\n([\s\S]*?)<\|im_end\|>\n?/g;
const OPEN_ANSWER = /^<\|im_start\|>assistant\n(?:<think>\n\n<\/think>\n\n)?([\s\S]*)$/;
const PLACEHOLDERS = /\{\{char\}\}|\{\{user\}\}|<START>/gi;
const MAX_ATTEMPTS = 3;
// Thinking counts against max_tokens. In tests it took 70 to 600 tokens a beat.
const THINKING_ROOM = 4000;

// ChatML text back into messages. A system turn after the first (the note before the last turn) is
// folded into the turn after it, since chat APIs expect the system prompt only at the top.
export function toMessages(prompt: string): { messages: Message[]; prefix: string } {
  const turns: Message[] = [];
  for (const m of prompt.matchAll(TURN)) turns.push({ role: m[1] as Message['role'], content: m[2] });
  // The answer left open at the end (no <|im_end|> after it).
  const prefix = prompt.slice(prompt.lastIndexOf('<|im_start|>')).match(OPEN_ANSWER)?.[1] ?? '';

  const messages: Message[] = [];
  let carry = '';
  for (const [i, t] of turns.entries()) {
    if (t.role === 'system' && i > 0) {
      carry += `${t.content}\n\n`;
      continue;
    }
    if (carry && t.role === 'user') {
      messages.push({ ...t, content: carry + t.content });
      carry = '';
    } else {
      if (carry) messages.push({ role: 'user', content: carry.trim() });
      carry = '';
      messages.push(t);
    }
  }
  if (carry) messages.push({ role: 'user', content: carry.trim() });
  return { messages, prefix };
}

// The fields of a grammar.ts objectGrammar, in order, with the rule each one follows.
const grammarFields = (grammar: string) => [...grammar.matchAll(/"\\"(\w+)\\":" ws (\w+)/g)].map((m) => [m[1], m[2]]);
const grammarKeys = (grammar: string) => grammarFields(grammar).map(([k]) => k);

// What each grammar.ts field rule allows, checked on the parsed value.
const RULE_CHECKS: Record<string, (v: unknown) => boolean> = {
  str: (v) => typeof v === 'string',
  gender: (v) => typeof v === 'string',
  age: (v) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 99,
  list: (v) => Array.isArray(v) && v.every((x) => typeof x === 'string'),
  bool: (v) => typeof v === 'boolean',
};
const isJsonGrammar = (grammar?: string) => !!grammar?.startsWith('root ::= "{"');

function hasLatin(value: unknown): boolean {
  if (typeof value === 'string') return /[A-Za-z]/.test(value.replace(PLACEHOLDERS, ''));
  if (Array.isArray(value)) return value.some(hasLatin);
  if (value && typeof value === 'object') return Object.values(value).some(hasLatin);
  return false;
}

// Whether a whole reply meets what the grammar would have enforced.
function fits(text: string, grammar?: string): boolean {
  if (!grammar) return true;
  if (!isJsonGrammar(grammar)) return !hasLatin(text);
  try {
    const obj = JSON.parse(text);
    return grammarFields(grammar).every(([k, rule]) => RULE_CHECKS[rule]?.(obj[k]) ?? k in obj) && !hasLatin(obj);
  } catch {
    return false;
  }
}

async function failure(res: Response): Promise<Error> {
  if (res.status === 401) return new Error('DeepSeek 的 API Key 不对，请在设置里检查');
  if (res.status === 402) return new Error('DeepSeek 账户余额不足，请先充值');
  if (res.status === 429) return new Error('DeepSeek 请求太频繁，请稍后再试');
  const detail = await res.text().catch(() => '');
  if (res.status === 400) console.error('DeepSeek 400:', detail.slice(0, 500));
  return new Error(`模型服务返回 ${res.status}`);
}

// Network failures say DeepSeek rather than the KoboldCpp message friendlyError would give.
function offline(err: unknown): never {
  if (err instanceof Error && /[一-鿿]/.test(err.message)) throw err;
  if ((err as Error)?.name === 'AbortError') throw err;
  const msg = friendlyError(err);
  throw new Error(msg.includes('KoboldCpp') ? '连不上 DeepSeek，请检查网络' : msg);
}

interface BalanceInfo {
  currency: string;
  total_balance: string;
}

// The account has one entry per currency (a CNY account also lists USD at 0). Show those with money
// in them, yuan first; with none, show the yuan entry so "¥0.00" says why.
export function showBalance(infos: BalanceInfo[]): string | undefined {
  const sign = (c: string) => (c === 'CNY' ? '¥' : c === 'USD' ? '$' : `${c} `);
  const sorted = [...infos].sort((a, b) => Number(b.currency === 'CNY') - Number(a.currency === 'CNY'));
  const funded = sorted.filter((i) => Number(i.total_balance) > 0);
  const shown = funded.length ? funded : sorted.slice(0, 1);
  return shown.length ? shown.map((i) => `${sign(i.currency)}${i.total_balance}`).join(' + ') : undefined;
}

export class DeepSeek {
  baseUrl: string;
  apiKey: string;
  model: string;
  // Foreground requests in flight, so stopping the story can cut them off.
  private running = new Set<AbortController>();

  constructor(baseUrl: string, apiKey: string) {
    this.baseUrl = (baseUrl || DEEPSEEK_URL).replace(/\/+$/, '');
    this.apiKey = apiKey;
    this.model = DEEPSEEK_MODEL;
  }

  private headers() {
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` };
  }

  async status(): Promise<{ ok: boolean; model?: string; maxContext?: number; balance?: string; error?: string }> {
    if (!this.apiKey) return { ok: false, error: '还没有填 API Key' };
    try {
      const res = await fetch(`${this.baseUrl}/user/balance`, { headers: this.headers(), signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw await failure(res);
      const data = await res.json();
      const balance = showBalance(data.balance_infos ?? []);
      if (data.is_available === false) return { ok: false, balance, error: 'DeepSeek 账户余额不足，请先充值' };
      return { ok: true, model: this.model, maxContext: DEEPSEEK_CONTEXT, balance };
    } catch (err) {
      try {
        offline(err);
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    }
  }

  private body(prompt: string, params: GenParams, stream: boolean) {
    const { messages, prefix } = toMessages(prompt);
    const json = isJsonGrammar(params.grammar);
    if (json) {
      // JSON mode wants the word "json" in the prompt; naming the keys stands in for the grammar.
      const keys = grammarKeys(params.grammar!).join('、');
      messages[0] = { ...messages[0], content: `${messages[0].content}\n\n输出一个 JSON 对象，字段依次是：${keys}。` };
    }
    if (prefix) messages.push({ role: 'assistant', content: prefix, prefix: true });
    const temperature = params.samplers?.temperature ?? params.temperature;
    // Continuing a beat (a prefix) never thinks: after thinking, about one answer in eight started
    // the cut-off line over instead of finishing it (2026-10-04 tests), which doubled it in the beat.
    // Thinking mode ignores temperature and picks its own sampling.
    const sampling = params.think && !prefix
      ? { thinking: { type: 'enabled' }, reasoning_effort: 'high', max_tokens: (params.maxLength ?? 500) + THINKING_ROOM }
      : { thinking: { type: 'disabled' }, max_tokens: params.maxLength ?? 500, temperature: typeof temperature === 'number' ? temperature : 1 };
    return {
      url: `${this.baseUrl}${prefix ? '/beta' : ''}/chat/completions`,
      body: JSON.stringify({
        model: this.model,
        messages,
        ...sampling,
        // ChatML stop markers mean nothing here.
        stop: (params.stop ?? []).filter((s) => !s.startsWith('<|im_')).slice(0, 16),
        response_format: { type: json ? 'json_object' : 'text' },
        stream,
      }),
    };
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
    const { url, body } = this.body(prompt, params, false);
    const ctrl = this.track(params.background);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: this.headers(),
        body,
        signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(600_000)]),
      });
      if (!res.ok) throw await failure(res);
      const data = await res.json();
      const choice = data.choices?.[0];
      if (choice?.finish_reason === 'content_filter') throw new Error('这段内容被 DeepSeek 拦截了');
      return choice?.message?.content ?? '';
    } catch (err) {
      offline(err);
    } finally {
      this.running.delete(ctrl);
    }
  }

  // With thinking on, about one beat in thirty ended after the thinking with no text at all
  // (2026-10-04 tests); that answer is asked for again.
  async *stream(prompt: string, params: GenParams = {}): AsyncGenerator<StreamChunk> {
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      if (yield* this.streamOnce(prompt, params)) return;
    }
  }

  // Returns whether it is finished: something was written, or the request was stopped.
  private async *streamOnce(prompt: string, params: GenParams): AsyncGenerator<StreamChunk, boolean> {
    const { url, body } = this.body(prompt, params, true);
    let wrote = false;
    const ctrl = this.track(params.background);
    try {
      const res = await fetch(url, { method: 'POST', headers: this.headers(), body, signal: ctrl.signal });
      if (!res.ok || !res.body) throw await failure(res);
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
            const payload = line.slice(5).trim();
            if (payload === '[DONE]') return wrote;
            const choice = JSON.parse(payload).choices?.[0];
            if (!choice) continue;
            if (choice.finish_reason === 'content_filter') throw new Error('这段内容被 DeepSeek 拦截了');
            const text: string = choice.delta?.content ?? '';
            if (text) wrote = true;
            // An empty answer's end isn't passed on, so it doesn't look finished before the retry.
            if (text || wrote) yield { text, finishReason: choice.finish_reason ?? null };
          }
        }
      }
      return wrote;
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
