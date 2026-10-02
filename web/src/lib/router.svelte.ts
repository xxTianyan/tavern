// Minimal hash router: #/ (library), #/story/3, #/new, #/characters, #/settings.
export type Route =
  | { name: 'library' }
  | { name: 'story'; id: number }
  | { name: 'new' }
  | { name: 'characters' }
  | { name: 'settings' };

function parse(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/');
  if (parts[0] === 'story' && Number(parts[1])) return { name: 'story', id: Number(parts[1]) };
  if (parts[0] === 'new') return { name: 'new' };
  if (parts[0] === 'characters') return { name: 'characters' };
  if (parts[0] === 'settings') return { name: 'settings' };
  return { name: 'library' };
}

export const router = $state({ route: parse(location.hash), hasHash: location.hash.length > 1 });

window.addEventListener('hashchange', () => {
  router.route = parse(location.hash);
});

export function go(path: string, replace = false): void {
  if (replace) {
    history.replaceState(null, '', `#${path}`);
    router.route = parse(location.hash);
  } else {
    location.hash = path;
    router.route = parse(`#${path}`);
  }
}
