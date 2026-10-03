import type { FastifyInstance } from 'fastify';
import * as repo from '../styles/repo.ts';
import { describeSample, draftStyle } from '../styles/ai.ts';
import { friendlyError } from '../llm/errors.ts';
import type { StyleFields } from '../../shared/types.ts';

type IdParams = { Params: { id: string } };

function validate(f: StyleFields): string | null {
  if (!f.name) return '给文风起个名字';
  if (!f.sample) return '写一段范文，AI 主要照着它写';
  return null;
}

export async function styleRoutes(app: FastifyInstance) {
  app.get('/api/styles', () => repo.listStyles());

  app.get<IdParams>('/api/styles/:id', (req, reply) => {
    return repo.getStyle(Number(req.params.id)) ?? reply.code(404).send({ error: '找不到这个文风' });
  });

  app.post<{ Body: Partial<StyleFields> }>('/api/styles', (req, reply) => {
    const f = repo.cleanFields(req.body ?? {});
    const error = validate(f);
    if (error) return reply.code(400).send({ error });
    return repo.createStyle(f);
  });

  app.put<IdParams & { Body: Partial<StyleFields> }>('/api/styles/:id', (req, reply) => {
    const f = repo.cleanFields(req.body ?? {});
    const error = validate(f);
    if (error) return reply.code(400).send({ error });
    return repo.updateStyle(Number(req.params.id), f) ?? reply.code(404).send({ error: '找不到这个文风' });
  });

  app.delete<IdParams>('/api/styles/:id', (req, reply) => {
    if (!repo.deleteStyle(Number(req.params.id))) return reply.code(404).send({ error: '找不到这个文风' });
    return { ok: true };
  });

  app.post<IdParams>('/api/styles/:id/copy', (req, reply) => {
    return repo.copyStyle(Number(req.params.id)) ?? reply.code(404).send({ error: '找不到这个文风' });
  });

  // 让 AI 写: tone, rules and a sample from a one-line description. Nothing is saved.
  app.post<{ Body: { idea?: string; pov?: string } }>('/api/styles/draft', async (req, reply) => {
    const idea = String(req.body?.idea ?? '').trim().slice(0, 300);
    if (!idea) return reply.code(400).send({ error: '先用一句话描述想要的文风' });
    try {
      return await draftStyle(idea, repo.cleanPov(req.body?.pov));
    } catch (err) {
      return reply.code(502).send({ error: friendlyError(err) });
    }
  });

  // The tone and rules a pasted sample shows. Nothing is saved.
  app.post<{ Body: { sample?: string } }>('/api/styles/describe', async (req, reply) => {
    const sample = String(req.body?.sample ?? '').trim().slice(0, 3000);
    if (!sample) return reply.code(400).send({ error: '先填一段范文' });
    try {
      return await describeSample(sample);
    } catch (err) {
      return reply.code(502).send({ error: friendlyError(err) });
    }
  });
}
