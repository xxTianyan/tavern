// Decides which world book entries go into a prompt, the way SillyTavern's World Info does:
// constant entries always; others when a keyword appears in the last few beats (plus secondary
// keyword logic); optionally recursing into the text of activated entries; then cut to a budget
// by insertion order.
import { estimateTokens } from '../llm/tokens.ts';
import type { WorldEntry, WorldSettings } from '../../shared/types.ts';

// SillyTavern stops recursing after a few rounds in practice; so do we.
const MAX_RECURSION = 3;

export interface Activated {
  // Always-on entries: stable between beats, so they sit with the setting at the top.
  constant: WorldEntry[];
  // Keyword entries: they change from beat to beat, so they go near the end of the prompt.
  triggered: WorldEntry[];
}

function matcher(key: string, caseSensitive: boolean): (text: string) => boolean {
  const re = key.match(/^\/(.+)\/([a-z]*)$/s);
  if (re) {
    try {
      const pattern = new RegExp(re[1], re[2].replace('g', ''));
      return (text) => pattern.test(text);
    } catch {
      // Not a valid expression: treat it as plain text.
    }
  }
  if (caseSensitive) return (text) => text.includes(key);
  const lower = key.toLowerCase();
  return (text) => text.toLowerCase().includes(lower);
}

function matches(e: WorldEntry, text: string): boolean {
  const hit = (k: string) => matcher(k, e.caseSensitive)(text);
  if (!e.keys.some(hit)) return false;
  if (e.secondaryKeys.length === 0) return true;
  const found = e.secondaryKeys.filter(hit).length;
  switch (e.logic) {
    case 'and_any':
      return found > 0;
    case 'and_all':
      return found === e.secondaryKeys.length;
    case 'not_any':
      return found === 0;
    case 'not_all':
      return found < e.secondaryKeys.length;
  }
}

// `recent` is the text to scan: the last few beats, newest last.
export function activate(entries: WorldEntry[], settings: WorldSettings, recent: string): Activated {
  const live = entries.filter((e) => e.enabled && e.content.trim());
  const picked = new Set<WorldEntry>(live.filter((e) => e.constant));
  let buffer = recent;
  for (let round = 0; round <= (settings.recursive ? MAX_RECURSION : 0) && buffer; round++) {
    const fresh = live.filter((e) => !picked.has(e) && matches(e, buffer));
    fresh.forEach((e) => picked.add(e));
    // The next round looks only at what was just added.
    buffer = fresh.map((e) => e.content).join('\n');
  }

  // Constant entries first, then the highest insertion order, until the budget is spent.
  const ranked = [...picked].sort((a, b) => Number(b.constant) - Number(a.constant) || b.order - a.order || a.id - b.id);
  let room = settings.budget;
  const kept = new Set<WorldEntry>();
  for (const e of ranked) {
    const cost = estimateTokens(e.content) + 8;
    if (cost > room) continue;
    room -= cost;
    kept.add(e);
  }

  // In the prompt, lower order comes first, so higher order sits closer to the story.
  const inOrder = [...kept].sort((a, b) => a.order - b.order || a.id - b.id);
  return { constant: inOrder.filter((e) => e.constant), triggered: inOrder.filter((e) => !e.constant) };
}

// Entries used for each story's most recent beat, shown in the world book panel.
export const lastUsed = new Map<number, number[]>();
