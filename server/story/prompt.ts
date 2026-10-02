import { chatml, type Turn } from '../llm/qwen.ts';
import type { Story } from './demo.ts';

const RULES = `你是一部互动小说的叙述者，和读者一起写故事。读者扮演主角"你"。

写作规则：
- 用第二人称叙述主角（"你"），其他角色用名字或第三人称。
- 每次只写一个叙事节拍：1～4 个自然段，完成一个动作、一轮对话或一个小事件，在自然的停顿处结束。
- 你负责旁白、环境和所有配角。不要替主角做重大决定，也不要替主角说关键台词；需要主角选择时，停在那里。
- 读者的输入是主角的行动或对白，接着它往下写，不要复述。
- 只输出正文。不要标题、不要编号、不要解释、不要提问读者。
- 所有角色都是成年人。`;

const CONTINUE = '（继续）';

export function buildPrompt(story: Story): string {
  const cast = story.characters.map((c) => `【${c.name}】${c.card}`).join('\n');
  const system = `${RULES}

## 写作风格
${story.style}

## 故事背景
${story.background}

## 主角
${story.protagonist}

## 角色
${cast}

## 当前章节
第${story.chapter.no}章 ${story.chapter.name}（${story.chapter.scene}）`;

  const turns: Turn[] = [{ role: 'system', content: system }];
  turns.push({ role: 'user', content: `开场：${story.opening}\n请写出开场段落。` });

  for (const beat of story.beats) {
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
