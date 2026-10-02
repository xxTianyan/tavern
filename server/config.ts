import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface Config {
  koboldUrl: string;
  port: number;
  // Overrides for the story prose samplers (server/llm/kobold.ts PROSE_SAMPLERS).
  samplers?: Record<string, number | string[]>;
}

const defaults: Config = {
  koboldUrl: 'http://127.0.0.1:5001',
  port: 8000,
};

export const rootDir = fileURLToPath(new URL('..', import.meta.url));
// TAVERN_DATA points at another data folder, e.g. for trying things on a scratch copy.
export const dataDir = process.env.TAVERN_DATA
  ? process.env.TAVERN_DATA.replace(/\/?$/, '/')
  : fileURLToPath(new URL('../data/', import.meta.url));

export function loadConfig(): Config {
  try {
    const raw = JSON.parse(readFileSync(dataDir + 'config.json', 'utf8'));
    return { ...defaults, ...raw };
  } catch {
    return defaults;
  }
}

// The app icon doubles as the picture for exported cards that have no avatar.
export function defaultAvatar(): Buffer {
  for (const dir of ['dist/', 'web/public/']) {
    try {
      return readFileSync(rootDir + dir + 'icon-512.png');
    } catch {
      // try the next location
    }
  }
  throw new Error('找不到默认头像');
}
