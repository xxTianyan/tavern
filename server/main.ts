import { existsSync } from 'node:fs';
import Fastify, { type FastifyReply } from 'fastify';
import fastifyStatic from '@fastify/static';
import { loadConfig, rootDir } from './config.ts';
import { Kobold } from './llm/kobold.ts';
import { STOP } from './llm/qwen.ts';
import * as repo from './story/repo.ts';
import { buildPrompt, tidy } from './story/prompt.ts';
import type { GenEvent, NewStoryInput, Pov, StoryPatch } from '../shared/types.ts';

const config = loadConfig();
const kobold = new Kobold(config.koboldUrl);
const app = Fastify({ logger: { level: 'warn' } });

repo.seedDemo();

// Only one generation at a time: there is a single GPU.
let running: { stopped: boolean } | null = null;

type IdParams = { Params: { id: string } };

function notFound(reply: FastifyReply) {
  return reply.code(404).send({ error: '找不到这个故事' });
}

app.get('/api/status', () => kobold.status());

app.get('/api/app', () => {
  const last = Number(repo.getSetting('lastStoryId'));
  return { lastStoryId: last && repo.getStory(last) ? last : null };
});

app.get('/api/stories', () => repo.listStories());

app.post<{ Body: Partial<NewStoryInput> }>('/api/stories', (req, reply) => {
  const b = req.body ?? {};
  const title = b.title?.trim();
  if (!title) return reply.code(400).send({ error: '给故事起个名字' });
  const pov: Pov = b.pov === 'first' || b.pov === 'third' ? b.pov : 'second';
  const id = repo.createStory({
    title,
    background: b.background?.trim() ?? '',
    style: b.style?.trim() ?? '',
    pov,
    protagonist: b.protagonist?.trim() ?? '',
    opening: b.opening?.trim() ?? '',
    characters: (b.characters ?? [])
      .map((c) => ({ name: c.name?.trim() ?? '', card: c.card?.trim() ?? '' }))
      .filter((c) => c.name),
  });
  return { id };
});

app.get<IdParams>('/api/stories/:id', (req, reply) => {
  const id = Number(req.params.id);
  const story = repo.getStory(id);
  if (!story) return notFound(reply);
  repo.markOpened(id);
  return story;
});

app.patch<IdParams & { Body: StoryPatch }>('/api/stories/:id', (req, reply) => {
  if (!repo.updateStory(Number(req.params.id), req.body ?? {})) return notFound(reply);
  return { ok: true };
});

app.delete<IdParams>('/api/stories/:id', (req, reply) => {
  if (running) return reply.code(409).send({ error: '正在生成，请先停止' });
  if (!repo.deleteStory(Number(req.params.id))) return notFound(reply);
  return { ok: true };
});

app.post<IdParams>('/api/stories/:id/copy', (req, reply) => {
  const id = repo.copyStory(Number(req.params.id));
  if (!id) return notFound(reply);
  return { id };
});

app.put<IdParams & { Body: { beatId: number | null; para?: number } }>('/api/stories/:id/position', (req) => {
  repo.setReadPosition(Number(req.params.id), req.body?.beatId ?? null, Math.max(0, Number(req.body?.para) || 0));
  return { ok: true };
});

app.post<IdParams>('/api/stories/:id/clear', (req, reply) => {
  if (running) return reply.code(409).send({ error: '正在生成，请先停止' });
  repo.clearBeats(Number(req.params.id));
  return { ok: true };
});

app.post('/api/generation/stop', async () => {
  if (running) {
    running.stopped = true;
    await kobold.abort();
  }
  return { ok: true };
});

app.post<IdParams & { Body: { input?: string } }>('/api/stories/:id/beats', async (req, reply) => {
  const storyId = Number(req.params.id);
  if (!repo.getStory(storyId)) return notFound(reply);
  if (running) return reply.code(409).send({ error: '正在生成，请先停止' });
  const job = { stopped: false };
  running = job;

  reply.hijack();
  reply.raw.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  const send = (e: GenEvent) => reply.raw.write(`data: ${JSON.stringify(e)}\n\n`);
  req.raw.on('close', () => {
    if (running === job && !reply.raw.writableEnded) {
      job.stopped = true;
      kobold.abort();
    }
  });

  let text = '';
  try {
    const input = req.body?.input?.trim();
    if (input) send({ type: 'user', beat: repo.addBeat(storyId, 'user', input) });

    const prompt = buildPrompt(repo.getStory(storyId)!);
    for await (const chunk of kobold.stream(prompt, { maxLength: 500, stop: STOP })) {
      if (chunk.text) {
        text += chunk.text;
        send({ type: 'token', text: chunk.text });
      }
    }
    const clean = tidy(text);
    send({ type: 'done', beat: clean ? repo.addBeat(storyId, 'ai', clean) : null, stopped: job.stopped });
  } catch (err) {
    // Keep whatever was written before the failure.
    const clean = tidy(text);
    if (clean) send({ type: 'done', beat: repo.addBeat(storyId, 'ai', clean), stopped: true });
    send({ type: 'error', message: `连不上模型：${(err as Error).message}` });
  } finally {
    running = null;
    reply.raw.end();
  }
});

const dist = rootDir + 'dist';
if (existsSync(dist)) {
  await app.register(fastifyStatic, { root: dist });
  app.setNotFoundHandler((_req, reply) => reply.sendFile('index.html'));
}

await app.listen({ host: '0.0.0.0', port: config.port });
console.log(`Tavern 已启动：http://localhost:${config.port}`);
console.log(`模型服务：${config.koboldUrl}`);
