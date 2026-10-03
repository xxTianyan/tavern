// The reader's input, split by how it is written: text in quotes is what the protagonist says,
// text in brackets is a direction for the narrator (what should happen next), the rest is what the
// protagonist does. Brackets inside quotes belong to the speech.

export type InputPart = { kind: 'act' | 'say' | 'direct'; text: string };

const QUOTES: Record<string, string> = { '“': '”', '"': '"', '「': '」', '『': '』' };
const OPEN = '（(';
const CLOSE = '）)';

function split(text: string): InputPart[] {
  const parts: InputPart[] = [];
  let buf = '';
  let kind: InputPart['kind'] = 'act';
  let closeQuote = '';
  let depth = 0;
  const flush = (next: InputPart['kind']) => {
    if (buf) parts.push({ kind, text: buf });
    buf = '';
    kind = next;
  };
  for (const ch of text) {
    if (kind === 'say') {
      buf += ch;
      if (ch === closeQuote) flush('act');
    } else if (kind === 'direct') {
      if (OPEN.includes(ch)) depth++;
      if (CLOSE.includes(ch) && --depth === 0) flush('act');
      else buf += ch;
    } else if (QUOTES[ch]) {
      flush('say');
      buf = ch;
      closeQuote = QUOTES[ch];
    } else if (OPEN.includes(ch)) {
      flush('direct');
      depth = 1;
    } else buf += ch;
  }
  flush('act');
  return parts;
}

export function parseInput(text: string): InputPart[] {
  // Commas and spaces left at the edges once speech and directions are cut out.
  return split(text)
    .map((p) => ({ ...p, text: p.kind === 'say' ? p.text.trim() : p.text.replace(/^[\s，,、；;：:]+|[\s，,、；;：:]+$/g, '') }))
    .filter((p) => p.text);
}

// The input without its directions, as it reads in the story.
export function withoutDirections(text: string): string {
  return split(text)
    .filter((p) => p.kind !== 'direct')
    .map((p) => p.text)
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
    .replace(/[，,、；;：:]+$/, '');
}
