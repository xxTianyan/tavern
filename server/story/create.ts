// Turns the new-story form into a stored story: snapshots library characters and names chapter one.
import { getCard, getCharacter } from '../characters/repo.ts';
import { addEntries } from '../world/repo.ts';
import { parseWorldBook } from '../../shared/worldbook.ts';
import { greetingText } from '../../shared/stcard.ts';
import { fullText } from '../characters/ai.ts';
import { withGpu } from '../llm/gpu.ts';
import { objectGrammar } from '../llm/grammar.ts';
import { kobold } from '../llm/model.ts';
import { chatml, STOP } from '../llm/qwen.ts';
import { snapshotStyle } from '../styles/repo.ts';
import type { Character, NewStoryInput, Pov, StoryCharacter, WorldEntryInput } from '../../shared/types.ts';
import { addBeat, addVersion, createStory, showVersion, type StorySeed } from './repo.ts';

// The text the model sees for a character. The full text already lists the age; the brief may not.
function cardText(c: Character): string {
  if (!c.brief) return fullText(c);
  return c.age ? `年龄：${c.age}\n${c.brief}` : c.brief;
}

function snapshot(c: Character, atStart: boolean): StoryCharacter {
  return { templateId: c.id, name: c.name, summary: c.summary, card: cardText(c), example: c.example, atStart };
}

function protagonistText(input: NewStoryInput, persona: Character | null): string {
  if (!persona) return input.protagonist.trim();
  return `名字：${persona.name}\n${cardText(persona)}`;
}

export function selfName(pov: Pov, persona: Character | null): string {
  if (pov === 'second') return '你';
  if (pov === 'first') return '我';
  return persona?.name ?? '主角';
}

const CHAPTER_GRAMMAR = objectGrammar([
  ['name', 'str'],
  ['time', 'str'],
  ['place', 'str'],
]);

// Asks the model for the first chapter's title and where/when it opens.
async function nameFirstChapter(seed: Omit<StorySeed, 'chapter'>): Promise<{ name: string; time: string; place: string }> {
  const prompt = chatml([
    {
      role: 'system',
      content: `你为中文互动小说拟定第一章的标题和开场的时间、地点。
要求：
- name：章节名，2 到 6 个字，有画面感，不要带"第一章"。
- time：开场的时间，2 到 6 个字，例如"深夜""初春清晨"。
- place：开场的地点，2 到 8 个字。
- 用简体中文，只输出 JSON。`,
    },
    {
      role: 'user',
      content: `故事：${seed.title}\n背景：${seed.background || '未说明'}\n开场：${seed.opening || '由你决定'}${seed.writingStyle ? `\n文风：${seed.writingStyle.name}。${seed.writingStyle.tone}` : ''}`,
    },
  ]);
  const text = await withGpu(() =>
    kobold.generate(prompt, { maxLength: 120, temperature: 0.7, grammar: CHAPTER_GRAMMAR, stop: STOP }),
  );
  return JSON.parse(text);
}

export async function createFromInput(input: NewStoryInput): Promise<number> {
  const persona = input.protagonistId ? getCharacter(input.protagonistId) : null;
  const characters = input.characterIds
    .map((id) => getCharacter(id))
    .filter((c): c is Character => !!c && c.kind === 'character');
  const greetings =
    characters.length === 1 && !input.opening.trim() && input.useGreeting !== false
      ? greetingsOf(characters[0], selfName(input.pov, persona))
      : [];
  // Who is there when the story opens. A card's greeting brings its character on stage.
  const atStart = (c: Character) => greetings.length > 0 || (input.openingIds?.includes(c.id) ?? true);
  const base = {
    title: input.title.trim(),
    background: input.background.trim(),
    writingStyle: input.styleId ? snapshotStyle(input.styleId) : null,
    pov: input.pov,
    protagonistId: persona?.id ?? null,
    protagonist: protagonistText(input, persona),
    opening: input.opening.trim(),
    characters: characters.map((c) => snapshot(c, atStart(c))),
  };
  const cast = [selfName(input.pov, persona), ...characters.filter(atStart).map((c) => c.name)].join('、');
  let chapter = { name: '开端', scene: cast };
  try {
    const c = await nameFirstChapter(greetings.length > 0 ? { ...base, opening: greetings[0].slice(0, 300) } : base);
    chapter = { name: c.name.trim() || '开端', scene: [c.time, c.place, cast].map((s) => s.trim()).filter(Boolean).join(' · ') };
  } catch (err) {
    console.warn(`章节名生成失败，使用默认值：${(err as Error).message}`);
  }
  const id = createStory({ ...base, chapter });
  addEntries(id, [...(input.world ?? []), ...cardBooks([persona, ...characters])]);
  // The greeting is the first beat; alternate greetings become its other versions, to swipe through.
  if (greetings.length > 0) {
    const beat = addBeat(id, 'ai', greetings[0]);
    for (const g of greetings.slice(1)) addVersion(id, beat.id, g);
    if (greetings.length > 1) showVersion(id, beat.id, 0);
  }
  return id;
}

// The card's first message and its alternates, as Chinese story text; foreign ones are skipped.
function greetingsOf(c: Character, user: string): string[] {
  const card = getCard(c.id) as { data?: { alternate_greetings?: unknown } } | null;
  const alternates = Array.isArray(card?.data?.alternate_greetings) ? card.data.alternate_greetings : [];
  const all = [c.firstMessage, ...alternates]
    .filter((g): g is string => typeof g === 'string')
    .map((g) => greetingText(g, c.name, user))
    .filter(Boolean);
  return [...new Set(all)];
}

// World books built into the chosen cards come along, as in SillyTavern.
function cardBooks(cards: (Character | null)[]): WorldEntryInput[] {
  return cards.flatMap((c) => {
    const card = c && getCard(c.id);
    if (!card) return [];
    try {
      return parseWorldBook(card, c.name).entries.map((e) => ({ ...e, source: c.name }));
    } catch {
      return [];
    }
  });
}
