import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface Config {
  koboldUrl: string;
  port: number;
}

const defaults: Config = {
  koboldUrl: 'http://127.0.0.1:5001',
  port: 8000,
};

export const rootDir = fileURLToPath(new URL('..', import.meta.url));
export const dataDir = fileURLToPath(new URL('../data/', import.meta.url));

export function loadConfig(): Config {
  try {
    const raw = JSON.parse(readFileSync(dataDir + 'config.json', 'utf8'));
    return { ...defaults, ...raw };
  } catch {
    return defaults;
  }
}
