// The opening of a style's sample, for previews.
export function firstLines(sample: string, n = 3): string {
  return sample
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, n)
    .join('\n');
}
