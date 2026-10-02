// Qwen ChatML template. The empty think block turns off thinking mode.

export interface Turn {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export const STOP = ['<|im_end|>', '<|im_start|>'];

export function chatml(turns: Turn[], prefill = ''): string {
  const body = turns.map((t) => `<|im_start|>${t.role}\n${t.content}<|im_end|>\n`).join('');
  return `${body}<|im_start|>assistant\n<think>\n\n</think>\n\n${prefill}`;
}
