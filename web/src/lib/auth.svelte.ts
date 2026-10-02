// Whether this device may use the app: 'setup' before any password exists, 'login' when signed out.
export const auth = $state<{ state: 'unknown' | 'ok' | 'login' | 'setup' }>({ state: 'unknown' });
