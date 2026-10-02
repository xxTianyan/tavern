// Rough token count for budgeting. Qwen packs about 1.4 Chinese characters into a token; other text
// runs about 3.5 characters per token. The estimate errs on the high side.
export function estimateTokens(text: string): number {
  let cjk = 0;
  for (const ch of text) if (ch >= '　' && ch <= '鿿') cjk++;
  return Math.ceil(cjk * 0.75 + (text.length - cjk) / 3.5);
}
