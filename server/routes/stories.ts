import type { FastifyInstance, FastifyReply } from 'fastify';
import { kobold } from '../llm/model.ts';
import { withGpu } from '../llm/gpu.ts';
import { STOP } from '../llm/qwen.ts';
import { friendlyError } from '../llm/errors.ts';
import * as repo from '../story/repo.ts';
import { buildPrompt, tidy } from '../story/prompt.ts';
import { createFromInput } from '../story/create.ts';
import type { GenEvent, NewStoryInput, Pov, StoryPatch } from '../../shared/types.ts';

// The story currently being written, so it can be stopped.
let running: { stopped: boolean } | null = null;

type IdParams = { Params: { id: string } };

function notFound(reply: FastifyReply) {
  return reply.code(404).send({ error: '找不到这个故事' });
}

export async function storyRoutes(app: FastifyInstance) {
  app.get('/api/status', () => kobold.status());

  app.get('/api/app', () => {
    const last = Number(repo.getSetting('lastStoryId'));
    return { lastStoryId: last && repo.getStory(last) ? last : null };
  });

  app.get('/api/stories', () => repo.listStories());

  app.post<{ Body: Partial<NewStoryInput> }>('/api/stories', async (req, reply) => {
    const b = req.body ?? {};
    const title = b.title?.trim();
    if (!title) return reply.code(400).send({ error: '给故事起个名字' });
    const characterIds = (b.characterIds ?? []).map(Number).filter(Boolean).slice(0, 3);
    if (characterIds.length === 0) return reply.code(400).send({ error: '至少选一个出场角色' });
    const pov: Pov = b.pov === 'first' || b.pov === 'third' ? b.pov : 'second';
    const id = await createFromInput({
      title,
      background: b.background ?? '',
      protagonistId: Number(b.protagonistId) || null,
      protagonist: b.protagonist ?? '',
      characterIds,
      styleTags: (b.styleTags ?? []).filter((k) => typeof k === 'string'),
      style: b.style ?? '',
      pov,
      opening: b.opening ?? '',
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
    // The response closing before we end it means the reader went away.
    reply.raw.on('close', () => {
      if (running === job && !reply.raw.writableEnded) {
        job.stopped = true;
        kobold.abort();
      }
    });

    let text = '';
    try {
      const input = req.body?.input?.trim();
      if (input) send({ type: 'user', beat: repo.addBeat(storyId, 'user', input) });

      await withGpu(async () => {
        if (job.stopped) return;
        const prompt = buildPrompt(repo.getStory(storyId)!);
        for await (const chunk of kobold.stream(prompt, { maxLength: 500, stop: STOP })) {
          if (chunk.text) {
            text += chunk.text;
            send({ type: 'token', text: chunk.text });
          }
        }
      });
      const clean = tidy(text);
      send({ type: 'done', beat: clean ? repo.addBeat(storyId, 'ai', clean) : null, stopped: job.stopped });
    } catch (err) {
      // Keep whatever was written before the failure.
      const clean = tidy(text);
      if (clean) send({ type: 'done', beat: repo.addBeat(storyId, 'ai', clean), stopped: true });
      send({ type: 'error', message: friendlyError(err) });
    } finally {
      running = null;
      reply.raw.end();
    }
  });
}
