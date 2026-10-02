const NUMERALS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];

// 1 → 一, 12 → 十二, 35 → 三十五.
export function chineseNumber(n: number): string {
  if (n <= 10) return NUMERALS[n];
  if (n < 20) return `十${NUMERALS[n - 10]}`;
  if (n < 100) return `${NUMERALS[Math.floor(n / 10)]}十${n % 10 ? NUMERALS[n % 10] : ''}`;
  return String(n);
}
