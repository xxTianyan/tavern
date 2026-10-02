// 纸书 / 夜读, or follow the system. Remembered per device.
export type Theme = 'system' | 'light' | 'dark';

const KEY = 'theme';
const COLORS = { light: '#f3ecdf', dark: '#17161a' };

export function getTheme(): Theme {
  try {
    const t = localStorage.getItem(KEY);
    return t === 'light' || t === 'dark' ? t : 'system';
  } catch {
    return 'system';
  }
}

export function applyTheme(theme: Theme = getTheme()): void {
  const root = document.documentElement;
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
  // The browser bar color follows: two media-specific tags normally, both forced when chosen.
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    const dark = meta.media.includes('dark');
    meta.content = theme === 'system' ? (dark ? COLORS.dark : COLORS.light) : COLORS[theme];
  }
}

export function setTheme(theme: Theme): void {
  try {
    if (theme === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {
    // Private mode: still applies for this visit.
  }
  applyTheme(theme);
}
