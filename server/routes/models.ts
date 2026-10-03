import type { FastifyInstance } from 'fastify';
import * as models from '../llm/models.ts';

type IdParams = { Params: { id: string } };
type Fields = { Body: { name?: string; url?: string } };

export async function modelRoutes(app: FastifyInstance) {
  // Each registered service with whether it is running now.
  app.get('/api/models', () => {
    models.forget();
    return models.probeAll();
  });

  app.post<Fields>('/api/models', (req, reply) => {
    if (!req.body?.url?.trim()) return reply.code(400).send({ error: '请填写地址' });
    return models.addModel(req.body.name ?? '', req.body.url);
  });

  app.put<IdParams & Fields>('/api/models/:id', (req, reply) => {
    const entry = models.updateModel(req.params.id, req.body ?? {});
    return entry ?? reply.code(404).send({ error: '找不到这个模型' });
  });

  app.delete<IdParams>('/api/models/:id', (req, reply) => {
    if (!models.deleteModel(req.params.id)) return reply.code(400).send({ error: '至少要保留一个模型' });
    return { ok: true };
  });

  app.put<IdParams>('/api/models/:id/preferred', (req) => {
    models.setPreferred(req.params.id);
    return { ok: true };
  });
}
