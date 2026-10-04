// The model every call goes to: the one picked in 设置, KoboldCpp or DeepSeek (see models.ts).
import type { GenParams, StreamChunk } from './kobold.ts';
import { forget, proseSamplers, requireActive, thinks, type Active } from './models.ts';
import type { ModelStatus } from '../../shared/types.ts';

export { config } from './models.ts';

// `prose` asks for the story prose samplers of the model in use (beats, 替我写, style samples).
export type CallParams = GenParams & { prose?: boolean };

// The service that last got a request, so stopping reaches the one that is writing.
let current: Active | null = null;

async function use(params: CallParams): Promise<[Active, GenParams]> {
  const a = await requireActive();
  current = a;
  const { prose, ...rest } = params;
  return [a, prose ? { ...rest, samplers: { ...proseSamplers(a), ...rest.samplers }, think: rest.think ?? thinks(a) } : rest];
}

// A failed call may mean the model was switched off; look again next time.
function lost(err: unknown): never {
  forget();
  throw err;
}

export const kobold = {
  async generate(prompt: string | ((a: Active) => string), params: CallParams = {}): Promise<string> {
    const [a, p] = await use(params);
    return a.client.generate(typeof prompt === 'function' ? prompt(a) : prompt, p).catch(lost);
  },

  async *stream(prompt: string | ((a: Active) => string), params: CallParams = {}): AsyncGenerator<StreamChunk> {
    const [a, p] = await use(params);
    try {
      yield* a.client.stream(typeof prompt === 'function' ? prompt(a) : prompt, p);
    } catch (err) {
      lost(err);
    }
  },

  async abort(): Promise<void> {
    await current?.client.abort();
  },

  async status(): Promise<ModelStatus> {
    forget();
    try {
      const a = await requireActive();
      return { ok: true, name: a.entry.name, model: a.model, maxContext: a.maxContext };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  },
};
