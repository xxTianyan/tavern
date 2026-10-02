import { chatml, type Turn } from '../llm/qwen.ts';
import type { Pov, StoryDetail } from '../../shared/types.ts';
import { styleInstructions } from '../../shared/styles.ts';

const POV: Record<Pov, string> = {
  second: '用第二人称叙述主角（"你"），其他角色用名字或第三人称。',
  first: '用第一人称叙述主角（"我"），其他角色用名字或第三人称。',
  third: '用第三人称叙述主角，称呼主角的名字；没有名字时称"他"或"她"。',
};

function rules(pov: Pov): string {
  return `你是一部互动小说的叙述者，和读者一起写故事。读者扮演主角。

写作规则：
- ${POV[pov]}
- 每次只写一个叙事节拍：1～4 个自然段，完成一个动作、一轮对话或一个小事件，在自然的停顿处结束。
- 你负责旁白、环境和所有配角。不要替主角做重大决定，也不要替主角说关键台词；需要主角选择时，停在那里。
- 读者的输入是主角的行动或对白，接着它往下写，不要复述。读者可能用任何人称输入，续写时统一成上面的视角。
- 用简体中文叙述，语言风格和前文保持一致。只有故事需要时（例如外国角色的一句原话、特定的术语），才少量使用其他语言。
- 只输出正文。不要标题、不要编号、不要解释、不要提问读者。
- 所有角色都是成年人。`;
}

const CONTINUE = '（继续）';

// With beforeSeq, only the beats before that point are used (for rewriting a beat).
export function buildPrompt(story: StoryDetail, beforeSeq = Infinity): string {
  const cast = story.characters.map((c) => `【${c.name}】${c.card}`).join('\n');
  const chapter = story.chapters[story.chapters.length - 1];
  const sections = [
    rules(story.pov),
    `## 写作风格\n${styleInstructions(story.styleTags, story.style)}`,
    story.background && `## 故事背景\n${story.background}`,
    story.protagonist && `## 主角\n${story.protagonist}`,
    cast && `## 角色\n${cast}`,
    chapter && `## 当前章节\n第${chapter.no}章 ${chapter.name}（${chapter.scene}）`,
  ];

  const turns: Turn[] = [{ role: 'system', content: sections.filter(Boolean).join('\n\n') }];
  turns.push({ role: 'user', content: `开场：${story.opening || '由你决定'}\n请写出开场段落。` });

  for (const beat of story.beats.filter((b) => b.seq < beforeSeq)) {
    const last = turns[turns.length - 1];
    if (beat.author === 'user') {
      turns.push({ role: 'user', content: beat.text });
    } else {
      if (last.role === 'assistant') turns.push({ role: 'user', content: CONTINUE });
      turns.push({ role: 'assistant', content: beat.text });
    }
  }
  if (turns[turns.length - 1].role === 'assistant') turns.push({ role: 'user', content: CONTINUE });

  return chatml(turns);
}

// Normalizes model output into clean paragraphs.
export function tidy(text: string): string {
  return text
    .replace(/\r/g, '')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .join('\n\n');
}
