// The model services the reader has registered. Only one GPU, so normally only one is running; 一梦
// uses the preferred one when it is up and otherwise whichever answers. The list lives in the
// settings table (so it travels with backups); config.json's koboldUrl seeds the first entry.
import { randomUUID } from 'node:crypto';
import { getSetting, setSetting } from '../story/repo.ts';
import { loadConfig } from '../config.ts';
import { Kobold, PROSE_SAMPLERS, type Samplers } from './kobold.ts';
import type { ModelEntry, ModelInfo } from '../../shared/types.ts';

export const config = loadConfig();

// Prompt budget when the entry doesn't set one. A 9B model writes better with less than its full
// 32K; bigger models get the same, since every extra token also slows a partly offloaded model.
const DEFAULT_PROMPT_BUDGET = 23000;
// Room kept free in the context for the reply.
const REPLY_ROOM = 1300;

// Models from this size up get a warmer prose temperature. In the 2026-10-04 comparison a 27B
// model kept to the rules and wrapped up scenes better at 1.0 than at 0.8; the 9B drifts at 1.0.
const LARGE_MODEL_B = 20;
const LARGE_MODEL_SAMPLERS: Samplers = { temperature: 1.0 };

export function listModels(): ModelEntry[] {
  const raw = getSetting('models');
  if (raw) return JSON.parse(raw);
  const seeded = [{ id: randomUUID(), name: '本地模型', url: config.koboldUrl }];
  setSetting('models', JSON.stringify(seeded));
  return seeded;
}

function saveModels(list: ModelEntry[]): void {
  setSetting('models', JSON.stringify(list));
  forget();
}

export function preferredId(): string | null {
  const id = getSetting('preferredModel');
  const list = listModels();
  return list.some((m) => m.id === id) ? id : (list[0]?.id ?? null);
}

export function setPreferred(id: string): void {
  setSetting('preferredModel', id);
  forget();
}

const cleanUrl = (url: string) => {
  let u = url.trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = `http://${u}`;
  return u;
};

export function addModel(name: string, url: string): ModelEntry {
  const entry = { id: randomUUID(), name: name.trim() || '模型', url: cleanUrl(url) };
  saveModels([...listModels(), entry]);
  return entry;
}

export function updateModel(id: string, patch: { name?: string; url?: string }): ModelEntry | null {
  const list = listModels();
  const entry = list.find((m) => m.id === id);
  if (!entry) return null;
  if (patch.name !== undefined) entry.name = patch.name.trim() || entry.name;
  if (patch.url !== undefined) entry.url = cleanUrl(patch.url) || entry.url;
  saveModels(list);
  return entry;
}

export function deleteModel(id: string): boolean {
  const list = listModels();
  if (list.length <= 1 || !list.some((m) => m.id === id)) return false;
  saveModels(list.filter((m) => m.id !== id));
  return true;
}

// ----- Which one is running -----

const clients = new Map<string, Kobold>();
const client = (url: string) => {
  let k = clients.get(url);
  if (!k) clients.set(url, (k = new Kobold(url)));
  return k;
};

export interface Active {
  entry: ModelEntry;
  kobold: Kobold;
  model: string;
  maxContext: number;
}

// Probes are cached briefly: every generation asks, and an unreachable address can take seconds.
const PROBE_TTL = 15_000;
let probed: { at: number; result: Promise<ModelInfo[]> } | null = null;

export function forget(): void {
  probed = null;
}

export function probeAll(): Promise<ModelInfo[]> {
  if (probed && Date.now() - probed.at < PROBE_TTL) return probed.result;
  const preferred = preferredId();
  const result = Promise.all(
    listModels().map(async (entry): Promise<ModelInfo> => {
      const s = await client(entry.url).status();
      return { ...entry, preferred: entry.id === preferred, online: s.ok, model: s.model, maxContext: s.maxContext };
    }),
  );
  probed = { at: Date.now(), result };
  return result;
}

export async function active(): Promise<Active | null> {
  const all = await probeAll();
  const pick = all.find((m) => m.online && m.preferred) ?? all.find((m) => m.online);
  if (!pick) return null;
  const { preferred: _p, online: _o, model, maxContext, ...entry } = pick;
  return { entry, kobold: client(entry.url), model: model ?? '', maxContext: maxContext ?? 32768 };
}

// Like active(), but fails with a message for the reader when nothing is running.
export async function requireActive(): Promise<Active> {
  const a = await active();
  if (a) return a;
  forget();
  throw new Error('连不上模型，请确认电脑上的 KoboldCpp 已经打开');
}

// Parameter count in billions, read from the model's file name ("…-27B-…").
export function sizeB(model: string): number | null {
  const m = model.match(/(\d+(?:\.\d+)?)\s*B(?![a-z])/i);
  return m ? Number(m[1]) : null;
}

export function proseSamplers(a: Active): Samplers {
  const large = (sizeB(a.model) ?? 0) >= LARGE_MODEL_B;
  return { ...PROSE_SAMPLERS, ...(large ? LARGE_MODEL_SAMPLERS : {}), ...config.samplers, ...a.entry.samplers };
}

export function promptBudget(a: Active): number {
  return Math.min(a.entry.promptBudget ?? DEFAULT_PROMPT_BUDGET, a.maxContext - REPLY_ROOM);
}
