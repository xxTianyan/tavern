import { existsSync } from 'node:fs';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { loadConfig, rootDir } from './config.ts';
import { Kobold } from './llm/kobold.ts';
import { STOP } from './llm/qwen.ts';
import { addBeat, getStory, resetStory, view } from './story/demo.ts';
import { buildPrompt, tidy } from './story/prompt.ts';
import type { GenEvent } from '../shared/types.ts';

const config = loadConfig();
const kobold = new Kobold(config.koboldUrl);
const app = Fastify({ logger: { level: 'warn' } });

// Only one generation at a time: there is a single GPU.
let running: { stopped: boolean } | null = null;

app.get('/api/status', () => kobold.status());

app.get('/api/story', () => view(getStory()));

app.post('/api/story/reset', (_req, reply) => {
  if (running) return reply.code(409).send({ error: '正在生成，请先停止' });
  resetStory();
  return view(getStory());
});

app.post('/api/story/stop', async () => {
  if (running) {
    running.stopped = true;
    await kobold.abort();
  }
  return { ok: true };
});

app.post<{ Body: { input?: string } }>('/api/story/beats', async (req, reply) => {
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
    if (input) send({ type: 'user', beat: addBeat('user', input) });

    const prompt = buildPrompt(getStory());
    for await (const chunk of kobold.stream(prompt, { maxLength: 500, stop: STOP })) {
      if (chunk.text) {
        text += chunk.text;
        send({ type: 'token', text: chunk.text });
      }
    }
    const clean = tidy(text);
    send({ type: 'done', beat: clean ? addBeat('ai', clean) : null, stopped: job.stopped });
  } catch (err) {
    // Keep whatever was written before the failure.
    const clean = tidy(text);
    if (clean) send({ type: 'done', beat: addBeat('ai', clean), stopped: true });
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
