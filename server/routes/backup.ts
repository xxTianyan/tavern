import type { FastifyInstance, FastifyReply } from 'fastify';
import { gpuIdle } from '../llm/gpu.ts';
import { memoryIdle, resetMemoryStatus } from '../memory/worker.ts';
import { isWriting } from './stories.ts';
import { translationIdle } from '../world/ai.ts';
import { exportStory, importStory, storyText } from '../backup/story.ts';
import { backupFilename, listBackups, makeBackup, readBackup, restoreBackup } from '../backup/full.ts';

type IdParams = { Params: { id: string } };

// Characters Windows and iOS refuse in file names.
const safeName = (s: string) => s.replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 80) || '一梦';

function attachment(reply: FastifyReply, filename: string, type: string) {
  return reply
    .header('Content-Type', type)
    .header('Content-Disposition', `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(filename)}`);
}

export async function backupRoutes(app: FastifyInstance) {
  // A backup arrives as the raw zip.
  app.addContentTypeParser(
    ['application/zip', 'application/octet-stream'],
    { parseAs: 'buffer', bodyLimit: 1024 * 1024 * 1024 },
    (_req, body, done) => done(null, body),
  );

  // ?branch=1 exports just this branch as a story of its own; ?format=text gives a plain-text book.
  app.get<IdParams & { Querystring: { branch?: string; format?: string } }>('/api/stories/:id/export', (req, reply) => {
    const id = Number(req.params.id);
    if (req.query.format === 'text') {
      const text = storyText(id);
      if (text === null) return reply.code(404).send({ error: '找不到这个故事' });
      const title = text.slice(0, text.indexOf('\n')).replace(/^《|》$/g, '');
      return attachment(reply, `${safeName(title)}.txt`, 'text/plain; charset=utf-8').send(text);
    }
    const file = exportStory(id, !!req.query.branch);
    if (!file) return reply.code(404).send({ error: '找不到这个故事' });
    return attachment(reply, `${safeName(file.title)}.json`, 'application/json; charset=utf-8').send(JSON.stringify(file));
  });

  app.post<{ Body: unknown }>('/api/stories/import', (req, reply) => {
    try {
      return { id: importStory(req.body) };
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  app.get('/api/backup', (_req, reply) => {
    const name = backupFilename();
    return attachment(reply, name, 'application/zip').send(makeBackup());
  });

  app.get('/api/backups', () => listBackups());

  const busy = () => isWriting() || !gpuIdle() || !memoryIdle() || !translationIdle();

  function restore(reply: FastifyReply, archive: Buffer | null) {
    if (!archive) return reply.code(404).send({ error: '找不到这份备份' });
    if (busy()) return reply.code(409).send({ error: '正在生成或整理记忆，请稍等一会儿再恢复' });
    try {
      restoreBackup(archive);
      resetMemoryStatus();
      return { ok: true };
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  }

  app.post<{ Body: Buffer }>('/api/backup/restore', (req, reply) =>
    restore(reply, Buffer.isBuffer(req.body) && req.body.length > 0 ? req.body : null),
  );

  app.post<{ Params: { name: string } }>('/api/backups/:name/restore', (req, reply) => restore(reply, readBackup(req.params.name)));
}
