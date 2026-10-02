import type { FastifyInstance } from 'fastify';
import * as repo from '../story/repo.ts';
import * as world from '../world/repo.ts';
import { lastUsed } from '../world/scan.ts';
import { startTranslation, translation } from '../world/ai.ts';
import { toStWorldBook } from '../../shared/worldbook.ts';
import type { WorldBook, WorldEntryInput, WorldSettings } from '../../shared/types.ts';

type IdParams = { Params: { id: string } };
type EntryParams = { Params: { id: string; entryId: string } };

const missing = { error: '找不到这个故事' };

export async function worldRoutes(app: FastifyInstance) {
  app.get<IdParams>('/api/stories/:id/world', (req, reply) => {
    const id = Number(req.params.id);
    if (!repo.getStory(id)) return reply.code(404).send(missing);
    const t = translation(id);
    return {
      entries: world.listEntries(id),
      settings: world.getSettings(id),
      lastUsed: lastUsed.get(id) ?? [],
      translating: t ? { done: t.done, total: t.total, failed: t.failed } : null,
    } satisfies WorldBook;
  });

  // One new entry, or many at once from an imported book.
  app.post<IdParams & { Body: { entries?: Partial<WorldEntryInput>[]; replaceSource?: string } }>(
    '/api/stories/:id/world/entries',
    (req, reply) => {
      const id = Number(req.params.id);
      if (!repo.getStory(id)) return reply.code(404).send(missing);
      const entries = (req.body?.entries ?? []).slice(0, 2000);
      if (entries.length === 0) return reply.code(400).send({ error: '没有可以添加的条目' });
      // Importing the same book again replaces what came from it before.
      if (req.body?.replaceSource) world.clearEntries(id, req.body.replaceSource);
      return { ids: world.addEntries(id, entries) };
    },
  );

  app.put<EntryParams & { Body: Partial<WorldEntryInput> }>('/api/stories/:id/world/entries/:entryId', (req, reply) => {
    const entry = world.updateEntry(Number(req.params.id), Number(req.params.entryId), req.body ?? {});
    return entry ?? reply.code(404).send({ error: '找不到这个条目' });
  });

  app.delete<EntryParams>('/api/stories/:id/world/entries/:entryId', (req, reply) => {
    const ok = world.deleteEntry(Number(req.params.id), Number(req.params.entryId));
    return ok ? { ok } : reply.code(404).send({ error: '找不到这个条目' });
  });

  // ?source=… removes one imported book; otherwise everything.
  app.delete<IdParams & { Querystring: { source?: string } }>('/api/stories/:id/world/entries', (req) => ({
    removed: world.clearEntries(Number(req.params.id), req.query.source),
  }));

  app.put<IdParams & { Body: Partial<WorldSettings> }>('/api/stories/:id/world/settings', (req, reply) => {
    const id = Number(req.params.id);
    if (!repo.getStory(id)) return reply.code(404).send(missing);
    return world.saveSettings(id, req.body ?? {});
  });

  app.get<IdParams>('/api/stories/:id/world/export', (req, reply) => {
    const id = Number(req.params.id);
    const story = repo.getStory(id);
    if (!story) return reply.code(404).send(missing);
    const name = `${story.title}·世界书`;
    return reply
      .header('Content-Disposition', `attachment; filename="world.json"; filename*=UTF-8''${encodeURIComponent(name)}.json`)
      .send(toStWorldBook(world.listEntries(id), name));
  });

  app.post<IdParams>('/api/stories/:id/world/translate', (req, reply) => {
    const id = Number(req.params.id);
    if (!repo.getStory(id)) return reply.code(404).send(missing);
    if (!startTranslation(id)) return reply.code(400).send({ error: '没有需要翻译的条目，或者已经在翻译了' });
    return { ok: true };
  });
}
