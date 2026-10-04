// Models often write the reader's input out again near the start of a beat (DeepSeek did it to
// about one input in three), so the same line shows up twice. This drops such paragraphs as the
// beat streams: each of the first few paragraphs is held back until it is complete, and one made
// almost entirely of the input's words is left out. Other paragraphs go out as soon as they end.

// Only this many opening paragraphs are checked.
const CHECKED = 3;
// Share of a paragraph's character pairs that must also be in the input.
const OVERLAP = 0.7;
// Shorter paragraphs ("“名字？”") may be another character picking up a word; they stay.
const MIN_CHARS = 5;

const plain = (text: string) => text.replace(/[\s\p{P}\p{S}]/gu, '');

function pairs(text: string): string[] {
  const chars = [...text];
  return chars.slice(1).map((c, i) => chars[i] + c);
}

export function isEcho(paragraph: string, input: string): boolean {
  const p = plain(paragraph);
  if ([...p].length < MIN_CHARS) return false;
  const known = new Set(pairs(plain(input)));
  const own = pairs(p);
  return own.filter((x) => known.has(x)).length / own.length >= OVERLAP;
}

// Feed it the streamed text; it returns what may be shown and saved. A beat that is nothing but the
// input comes back whole rather than empty.
export function echoFilter(input: string | undefined) {
  let held = '';
  let dropped = '';
  let shown = false;
  let checked = 0;
  let open = !input?.trim();
  const settle = (final: boolean): string => {
    let out = '';
    while (!open) {
      const end = held.indexOf('\n');
      if (end < 0 && !final) break;
      const para = end < 0 ? held : held.slice(0, end + 1);
      held = held.slice(para.length);
      if (!para.trim()) out += para;
      else {
        if (isEcho(para, input!)) dropped += para;
        else out += para;
        if (++checked >= CHECKED) open = true;
      }
      if (end < 0) open = true;
    }
    if (open) {
      out += held;
      held = '';
    }
    if (final && !shown && !out.trim()) out = dropped + out;
    shown ||= out.trim() !== '';
    return out;
  };
  return {
    push(chunk: string): string {
      if (open) return chunk;
      held += chunk;
      return settle(false);
    },
    end(): string {
      return open ? '' : settle(true);
    },
  };
}
