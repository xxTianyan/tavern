import type { CharacterKind } from '../../../shared/types.ts';

// Minimal hash router.
export type Route =
  | { name: 'library' }
  | { name: 'story'; id: number }
  | { name: 'new' }
  | { name: 'characters'; kind: CharacterKind }
  | { name: 'character'; id: number }
  | { name: 'characterNew'; kind: CharacterKind }
  | { name: 'characterGenerate'; kind: CharacterKind }
  | { name: 'styles' }
  | { name: 'style'; id: number }
  | { name: 'styleNew'; ai: boolean }
  | { name: 'settings' };

const kindOf = (s?: string): CharacterKind => (s === 'persona' ? 'persona' : 'character');

function parse(hash: string): Route {
  const [a, b, c] = hash.replace(/^#\/?/, '').split('/');
  if (a === 'story' && Number(b)) return { name: 'story', id: Number(b) };
  if (a === 'new') return { name: 'new' };
  if (a === 'settings') return { name: 'settings' };
  if (a === 'styles') {
    if (b === 'new') return { name: 'styleNew', ai: c === 'ai' };
    if (Number(b)) return { name: 'style', id: Number(b) };
    return { name: 'styles' };
  }
  if (a === 'characters') {
    if (b === 'new') return { name: 'characterNew', kind: kindOf(c) };
    if (b === 'generate') return { name: 'characterGenerate', kind: kindOf(c) };
    if (Number(b)) return { name: 'character', id: Number(b) };
    return { name: 'characters', kind: kindOf(b) };
  }
  return { name: 'library' };
}

export const router = $state({ route: parse(location.hash), hasHash: location.hash.length > 1 });

window.addEventListener('hashchange', () => {
  router.route = parse(location.hash);
});

export function go(path: string, replace = false): void {
  if (replace) {
    history.replaceState(null, '', `#${path}`);
  } else {
    location.hash = path;
  }
  router.route = parse(`#${path}`);
}
