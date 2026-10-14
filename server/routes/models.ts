import type { FastifyInstance } from 'fastify';
import * as models from '../llm/models.ts';

type IdParams = { Params: { id: string } };
type Fields = { Body: models.ModelFields };

export async function modelRoutes(app: FastifyInstance) {
  // Each registered service with whether it is running now.
  app.get('/api/models', () => {
    models.forget();
    return models.probeAll();
  });

  app.post<Fields>('/api/models', (req, reply) => {
    const body = req.body ?? {};
    if (body.kind === 'deepseek' || body.kind === 'gemini') {
      if (!body.apiKey?.trim()) return reply.code(400).send({ error: '请填写 API Key' });
    } else if (!body.url?.trim()) return reply.code(400).send({ error: '请填写地址' });
    const { apiKey: _k, ...entry } = models.addModel(body);
    return entry;
  });

  app.put<IdParams & Fields>('/api/models/:id', (req, reply) => {
    const entry = models.updateModel(req.params.id, req.body ?? {});
    if (!entry) return reply.code(404).send({ error: '找不到这个模型' });
    const { apiKey: _k, ...shown } = entry;
    return shown;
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
