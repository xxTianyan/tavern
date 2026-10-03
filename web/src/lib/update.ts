import { getVersion } from './api.ts';
import { router } from './router.svelte.ts';

// Set by a page while reloading would lose something (a beat being written, an open edit).
export const pageBusy = { value: false };

// Pages with nothing unsaved besides what they keep themselves.
const SAFE = new Set(['library', 'story', 'characters', 'styles', 'settings']);

// When the app comes back to the foreground, picks up a newer build if one was installed.
export function watchForUpdates(): void {
  if (import.meta.env.DEV) return;
  let stale = false;
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    if (!stale) {
      try {
        const { id } = await getVersion();
        stale = id !== 'dev' && id !== __BUILD_ID__;
      } catch {
        return;
      }
    }
    if (stale && SAFE.has(router.route.name) && !pageBusy.value) location.reload();
  });
}
