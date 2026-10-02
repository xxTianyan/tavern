// Prototype only: a single in-memory story. Replaced by the database in step 2.
import type { Author, Beat, StoryView } from '../../shared/types.ts';

export interface Story extends StoryView {
  background: string;
  style: string;
  protagonist: string;
  characters: { name: string; card: string }[];
  opening: string;
}

function fresh(): Story {
  return {
    title: '雾港',
    chapter: { no: 1, name: '雨夜码头', scene: '深夜 · 旧港区 · 你、沈既白' },
    background:
      '民国风格的虚构港口城市"雾港"。码头、货栈、茶楼与租界交错，情报在黑市里流通。你在寻找三年前失踪的哥哥，线索指向一个叫沈既白的情报商。',
    style: '文艺、悬疑。克制，留白，注重环境和细节描写，对白简短。',
    protagonist: '你：二十六岁，报馆校对员，外表温和，心思缜密，不擅长说谎。',
    characters: [
      {
        name: '沈既白',
        card: '三十二岁，男，雾港码头的情报商。话少，冷淡，说话常带半分嘲讽；记仇，也记恩。习惯在栏杆上按灭香烟。知道一些关于你哥哥的事，但不会轻易开口。',
      },
    ],
    opening: '雨夜，旧港区码头。你按约定来见沈既白，但来晚了一刻钟。',
    beats: [],
  };
}

let story = fresh();
let nextId = 1;

export function getStory(): Story {
  return story;
}

export function addBeat(author: Author, text: string): Beat {
  const beat = { id: nextId++, author, text };
  story.beats.push(beat);
  return beat;
}

export function resetStory(): void {
  story = fresh();
}

export function view(s: Story): StoryView {
  return { title: s.title, chapter: s.chapter, beats: s.beats };
}
