// What the cloud adapters (DeepSeek, Gemini) share. Callers build Qwen ChatML text; it is split back
// into chat messages here. Cloud APIs don't take GBNF grammars, so what a grammar would have enforced
// is checked on the reply instead: JSON grammars want a reply that parses with every key the grammar
// names, and grammars from grammar.ts also forbid Latin letters.
import { friendlyError } from './errors.ts';

export interface Message {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const TURN = /<\|im_start\|>(system|user|assistant)\n([\s\S]*?)<\|im_end\|>\n?/g;
const OPEN_ANSWER = /^<\|im_start\|>assistant\n(?:<think>\n\n<\/think>\n\n)?([\s\S]*)$/;
const PLACEHOLDERS = /\{\{char\}\}|\{\{user\}\}|<START>/gi;

// ChatML text back into messages, plus the start of the answer written in after the empty think
// block (接着写). A system turn after the first (the note before the last turn) is folded into the
// turn after it, since chat APIs expect the system prompt only at the top.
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
export const grammarFields = (grammar: string) =>
  [...grammar.matchAll(/"\\"(\w+)\\":" ws (\w+)/g)].map((m) => [m[1], m[2]] as [string, string]);
export const grammarKeys = (grammar: string) => grammarFields(grammar).map(([k]) => k);
export const isJsonGrammar = (grammar?: string) => !!grammar?.startsWith('root ::= "{"');

// What each grammar.ts field rule allows, checked on the parsed value.
const RULE_CHECKS: Record<string, (v: unknown) => boolean> = {
  str: (v) => typeof v === 'string',
  gender: (v) => typeof v === 'string',
  age: (v) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 99,
  list: (v) => Array.isArray(v) && v.every((x) => typeof x === 'string'),
  bool: (v) => typeof v === 'boolean',
};

function hasLatin(value: unknown): boolean {
  if (typeof value === 'string') return /[A-Za-z]/.test(value.replace(PLACEHOLDERS, ''));
  if (Array.isArray(value)) return value.some(hasLatin);
  if (value && typeof value === 'object') return Object.values(value).some(hasLatin);
  return false;
}

// Whether a whole reply meets what the grammar would have enforced.
export function fits(text: string, grammar?: string): boolean {
  if (!grammar) return true;
  if (!isJsonGrammar(grammar)) return !hasLatin(text);
  try {
    const obj = JSON.parse(text);
    return grammarFields(grammar).every(([k, rule]) => RULE_CHECKS[rule]?.(obj[k]) ?? k in obj) && !hasLatin(obj);
  } catch {
    return false;
  }
}

// Network failures name the service rather than giving friendlyError's KoboldCpp message.
export function offline(err: unknown, service: string): never {
  if (err instanceof Error && /[一-鿿]/.test(err.message)) throw err;
  if ((err as Error)?.name === 'AbortError') throw err;
  const msg = friendlyError(err);
  throw new Error(msg.includes('KoboldCpp') ? `连不上 ${service}，请检查网络` : msg);
}
