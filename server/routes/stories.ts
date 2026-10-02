import type { FastifyInstance, FastifyReply } from 'fastify';
import { kobold } from '../llm/model.ts';
import { withGpu } from '../llm/gpu.ts';
import { STOP } from '../llm/qwen.ts';
import { friendlyError } from '../llm/errors.ts';
import * as repo from '../story/repo.ts';
import { buildPrompt, tidy } from '../story/prompt.ts';
import { createFromInput } from '../story/create.ts';
import type { Beat, GenEvent, NewStoryInput, Pov, StoryPatch } from '../../shared/types.ts';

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

  // Streams one beat: the next one (optionally after the reader's input), or a rewrite of `rewrite`.
  async function stream(
    reply: FastifyReply,
    storyId: number,
    opts: { input?: string; rewrite?: Beat },
  ) {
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

    // Saves what was written. A rewrite replaces the beat (as a new version) and drops what followed it.
    const save = (text: string, stopped: boolean) => {
      const clean = tidy(text);
      if (!clean) return send({ type: 'done', beat: null, stopped });
      const target = opts.rewrite;
      if (!target) return send({ type: 'done', beat: repo.addBeat(storyId, 'ai', clean), stopped });
      repo.deleteAfter(storyId, target.seq);
      send({ type: 'done', beat: repo.addVersion(storyId, target.id, clean), stopped, removedAfter: target.seq });
    };

    let text = '';
    try {
      const input = opts.input?.trim();
      if (input) send({ type: 'user', beat: repo.addBeat(storyId, 'user', input) });

      await withGpu(async () => {
        if (job.stopped) return;
        const prompt = buildPrompt(repo.getStory(storyId)!, opts.rewrite?.seq);
        for await (const chunk of kobold.stream(prompt, { maxLength: 500, stop: STOP })) {
          if (chunk.text) {
            text += chunk.text;
            send({ type: 'token', text: chunk.text });
          }
        }
      });
      save(text, job.stopped);
    } catch (err) {
      // Keep whatever was written before the failure.
      if (tidy(text)) save(text, true);
      send({ type: 'error', message: friendlyError(err) });
    } finally {
      running = null;
      reply.raw.end();
    }
  }

  const busy = (reply: FastifyReply) => reply.code(409).send({ error: '正在生成，请先停止' });
  type BeatParams = { Params: { id: string; beatId: string } };

  app.post<IdParams & { Body: { input?: string } }>('/api/stories/:id/beats', async (req, reply) => {
    const storyId = Number(req.params.id);
    if (!repo.getStory(storyId)) return notFound(reply);
    if (running) return busy(reply);
    await stream(reply, storyId, { input: req.body?.input });
  });

  app.post<BeatParams>('/api/stories/:id/beats/:beatId/regenerate', async (req, reply) => {
    const storyId = Number(req.params.id);
    const beat = repo.getBeat(storyId, Number(req.params.beatId));
    if (!beat) return reply.code(404).send({ error: '找不到这一段' });
    if (beat.author !== 'ai') return reply.code(400).send({ error: '只能重新生成故事正文' });
    if (running) return busy(reply);
    await stream(reply, storyId, { rewrite: beat });
  });

  app.put<BeatParams & { Body: { text?: string } }>('/api/stories/:id/beats/:beatId', (req, reply) => {
    const text = req.body?.text?.trim();
    if (!text) return reply.code(400).send({ error: '内容不能为空' });
    if (running) return busy(reply);
    const beat = repo.addVersion(Number(req.params.id), Number(req.params.beatId), tidy(text));
    return beat ?? reply.code(404).send({ error: '找不到这一段' });
  });

  app.put<BeatParams & { Body: { version?: number } }>('/api/stories/:id/beats/:beatId/version', (req, reply) => {
    if (running) return busy(reply);
    const beat = repo.showVersion(Number(req.params.id), Number(req.params.beatId), Number(req.body?.version));
    return beat ?? reply.code(404).send({ error: '找不到这个版本' });
  });

  app.delete<BeatParams>('/api/stories/:id/beats/:beatId/after', (req, reply) => {
    const storyId = Number(req.params.id);
    const beat = repo.getBeat(storyId, Number(req.params.beatId));
    if (!beat) return reply.code(404).send({ error: '找不到这一段' });
    if (running) return busy(reply);
    return { removed: repo.deleteAfter(storyId, beat.seq) };
  });

  app.post<IdParams & { Body: { beatId?: number } }>('/api/stories/:id/branch', (req, reply) => {
    if (running) return busy(reply);
    const result = repo.branchAt(Number(req.params.id), Number(req.body?.beatId));
    return result ?? reply.code(404).send({ error: '找不到这一段' });
  });
}
