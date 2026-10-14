// The model services the reader has registered: KoboldCpp on the PC (one GPU, so normally only one
// is running) or a cloud API (DeepSeek, Gemini). Every story uses the one the reader picked. When that is a
// local model that isn't running, another running local model stands in; the cloud is never picked
// on its own (it costs money and sends the story out), and a picked cloud model has no stand-in.
// The list lives in the settings table (so it travels with backups, API key included);
// config.json's koboldUrl seeds the first entry.
import { randomUUID } from 'node:crypto';
import { getSetting, setSetting } from '../story/repo.ts';
import { loadConfig } from '../config.ts';
import { Kobold, PROSE_SAMPLERS, THINK_TOKENS, type Samplers } from './kobold.ts';
import { DeepSeek, DEEPSEEK_URL } from './deepseek.ts';
import { Gemini, GEMINI_URL } from './gemini.ts';
import type { CloudKind, ModelEntry, ModelInfo } from '../../shared/types.ts';
import { cleanSamplers, samplerParams } from '../../shared/samplers.ts';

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

// Cloud models take only temperature (DeepSeek has no Min-P or DRY, and top_p is fixed outside
// thinking mode; DeepSeek ignores it while thinking). 1.0 is also Google's advice for Gemini 3.
// DeepSeek's docs suggest 1.5 for creative writing, but on the real API (deepseek-flash, 2026-10-04)
// that fell into word salad by the second beat and 1.3 by the third: with nothing cutting the tail,
// rare characters pile up and the garbage in the history feeds more. 1.0, V4's recommended value,
// stayed coherent over 8 beats in three styles.
const CLOUD_PROSE_SAMPLERS: Samplers = { temperature: 1.0 };
// The cloud context is huge and cached input is nearly free, so more of the story fits. The history
// is trimmed in steps of this many beats so the prompt's start stays the same (and cached) a while.
const CLOUD_PROMPT_BUDGET = 60000;
const CLOUD_HISTORY_STEP = 20;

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
  // Without a valid pick, fall back to a local model, never silently to the cloud.
  return list.some((m) => m.id === id) ? id : ((list.find((m) => !isCloud(m)) ?? list[0])?.id ?? null);
}

export function setPreferred(id: string): void {
  setSetting('preferredModel', id);
  forget();
}

// 附加提示词 is pasted text; capped so a whole preset can't swamp a local model's context.
const EXTRA_PROMPT_CHARS = 4000;
const cleanExtra = (text: string) => text.trim().slice(0, EXTRA_PROMPT_CHARS);

const cleanUrl = (url: string) => {
  let u = url.trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = `http://${u}`;
  return u;
};

export interface ModelFields {
  name?: string;
  url?: string;
  kind?: CloudKind;
  apiKey?: string;
  thinking?: boolean;
  selfCheck?: boolean;
  extraPrompt?: string;
  // The reader's prose samplers (shared/samplers.ts); an empty object goes back to the defaults.
  samplers?: Record<string, number>;
}

const CLOUD: Record<CloudKind, { name: string; url: string }> = {
  deepseek: { name: 'DeepSeek', url: DEEPSEEK_URL },
  gemini: { name: 'Gemini', url: GEMINI_URL },
};
export const cloudName = (entry: ModelEntry) => (entry.kind ? CLOUD[entry.kind].name : '');

export function addModel(f: ModelFields): ModelEntry {
  const cloud = f.kind && CLOUD[f.kind];
  const entry: ModelEntry = cloud
    ? {
        id: randomUUID(),
        name: f.name?.trim() || cloud.name,
        url: cleanUrl(f.url ?? '') || cloud.url,
        kind: f.kind,
        apiKey: f.apiKey?.trim() ?? '',
        thinking: f.thinking ?? true,
      }
    : { id: randomUUID(), name: f.name?.trim() || '模型', url: cleanUrl(f.url ?? ''), thinking: f.thinking ?? false };
  if (f.samplers) entry.samplers = cleanSamplers(isCloud(entry), f.samplers);
  if (f.selfCheck !== undefined) entry.selfCheck = f.selfCheck;
  if (f.extraPrompt?.trim()) entry.extraPrompt = cleanExtra(f.extraPrompt);
  saveModels([...listModels(), entry]);
  return entry;
}

export function updateModel(id: string, patch: ModelFields): ModelEntry | null {
  const list = listModels();
  const entry = list.find((m) => m.id === id);
  if (!entry) return null;
  if (patch.name !== undefined) entry.name = patch.name.trim() || entry.name;
  if (patch.url !== undefined) entry.url = cleanUrl(patch.url) || entry.url;
  if (patch.thinking !== undefined) entry.thinking = patch.thinking;
  if (patch.selfCheck !== undefined) entry.selfCheck = patch.selfCheck;
  if (patch.extraPrompt !== undefined) entry.extraPrompt = cleanExtra(patch.extraPrompt);
  if (patch.samplers) entry.samplers = cleanSamplers(isCloud(entry), patch.samplers);
  if (entry.kind === 'deepseek') delete entry.cloudModel;
  // An empty key field means "keep the one saved".
  if (isCloud(entry) && patch.apiKey?.trim()) entry.apiKey = patch.apiKey.trim();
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

type Client = Kobold | DeepSeek | Gemini;
const clients = new Map<string, Client>();
function client(entry: ModelEntry): Client {
  const key = isCloud(entry) ? `${entry.kind}|${entry.url}|${entry.apiKey}` : entry.url;
  let c = clients.get(key);
  if (!c) {
    const apiKey = entry.apiKey ?? '';
    c = entry.kind === 'deepseek' ? new DeepSeek(entry.url, apiKey) : entry.kind === 'gemini' ? new Gemini(entry.url, apiKey) : new Kobold(entry.url);
    clients.set(key, c);
  }
  return c;
}

export interface Active {
  entry: ModelEntry;
  client: Client;
  model: string;
  maxContext: number;
}

export const isCloud = (entry: ModelEntry) => !!entry.kind;

// Probes are cached briefly: every generation asks, and an unreachable address can take seconds.
const PROBE_TTL = 15_000;
const probes = new Map<string, { at: number; result: Promise<ModelInfo> }>();

export function forget(): void {
  probes.clear();
}

function probe(entry: ModelEntry, preferred: string | null): Promise<ModelInfo> {
  const cached = probes.get(entry.id);
  if (cached && Date.now() - cached.at < PROBE_TTL) return cached.result;
  const result = client(entry)
    .status()
    .then((s): ModelInfo => {
      const { apiKey, ...shown } = entry;
      const info: ModelInfo = {
        ...shown,
        preferred: entry.id === preferred,
        online: s.ok,
        model: s.model,
        maxContext: s.maxContext,
        proseDefaults: proseDefaults(entry, s.model ?? ''),
      };
      if (isCloud(entry)) Object.assign(info, { hasKey: !!apiKey, balance: 'balance' in s ? s.balance : undefined, error: s.error });
      return info;
    });
  probes.set(entry.id, { at: Date.now(), result });
  return result;
}

export function probeAll(): Promise<ModelInfo[]> {
  const preferred = preferredId();
  return Promise.all(listModels().map((entry) => probe(entry, preferred)));
}

// The model to use, with why there is none when nothing can be used.
async function choose(): Promise<{ active: Active | null; error: string }> {
  const list = listModels();
  const preferred = preferredId();
  const chosen = list.find((m) => m.id === preferred);
  const toActive = (info: ModelInfo): Active => {
    const entry = list.find((m) => m.id === info.id)!;
    return { entry, client: client(entry), model: info.model ?? '', maxContext: info.maxContext ?? 32768 };
  };
  // A picked cloud model is used alone, so the local ones aren't probed.
  if (chosen && isCloud(chosen)) {
    const info = await probe(chosen, preferred);
    return { active: info.online ? toActive(info) : null, error: info.error ?? `连不上 ${cloudName(chosen)}，请检查网络` };
  }
  const local = await Promise.all(list.filter((m) => !isCloud(m)).map((m) => probe(m, preferred)));
  const pick = local.find((m) => m.online && m.preferred) ?? local.find((m) => m.online);
  return { active: pick ? toActive(pick) : null, error: '连不上模型，请确认电脑上的 KoboldCpp 已经打开' };
}

export async function active(): Promise<Active | null> {
  return (await choose()).active;
}

// Like active(), but fails with a message for the reader when nothing can be used.
export async function requireActive(): Promise<Active> {
  const { active, error } = await choose();
  if (active) return active;
  forget();
  throw new Error(error);
}

// Parameter count in billions, read from the model's file name ("…-27B-…").
export function sizeB(model: string): number | null {
  const m = model.match(/(\d+(?:\.\d+)?)\s*B(?![a-z])/i);
  return m ? Number(m[1]) : null;
}

// The prose samplers before the reader's own settings: a local model's size decides its temperature
// (unknown while it isn't running), and config.json can override.
function baseSamplers(entry: ModelEntry, model: string): Samplers {
  if (isCloud(entry)) return CLOUD_PROSE_SAMPLERS;
  const large = (sizeB(model) ?? 0) >= LARGE_MODEL_B;
  return { ...PROSE_SAMPLERS, ...(large ? LARGE_MODEL_SAMPLERS : {}), ...config.samplers };
}

// The values 设置 shows for "恢复默认".
function proseDefaults(entry: ModelEntry, model: string): Record<string, number> {
  const base = baseSamplers(entry, model);
  return Object.fromEntries(samplerParams(isCloud(entry)).map((p) => [p.key, base[p.key] as number]));
}

export function proseSamplers(a: Active): Samplers {
  return { ...baseSamplers(a.entry, a.model), ...a.entry.samplers };
}

// Whether story prose on this model thinks first (设置's 先思考再写). Cloud entries do unless it
// was turned off; local ones don't unless it was turned on. In the 2026-10-04 tests DeepSeek's
// thinking gave more purposeful plotting for about a second's wait. Background work never thinks:
// on DeepSeek, 9B and 27B it was no more accurate and two to four times slower.
export const thinks = (a: Active) => a.entry.thinking ?? isCloud(a.entry);

// Whether each new beat is checked against the story so far (写完自检). Cloud models do unless it
// was turned off (a check costs it a few seconds); local ones don't unless it was turned on.
export const selfChecks = (a: Active) => a.entry.selfCheck ?? isCloud(a.entry);

export function promptBudget(a: Active): number {
  const fallback = isCloud(a.entry) ? CLOUD_PROMPT_BUDGET : DEFAULT_PROMPT_BUDGET;
  // A thinking local model writes its thoughts into the same context.
  const thinking = !isCloud(a.entry) && thinks(a) ? THINK_TOKENS : 0;
  return Math.min(a.entry.promptBudget ?? fallback, a.maxContext - REPLY_ROOM - thinking);
}

// How many beats at a time the oldest history is dropped in (see buildPrompt). Local models drop one
// at a time: their budget is small and every beat of context counts.
export function historyStep(a: Active): number {
  return isCloud(a.entry) ? CLOUD_HISTORY_STEP : 1;
}
