import type { FastifyInstance } from 'fastify';
import * as repo from '../characters/repo.ts';
import { BRIEF_THRESHOLD, brainstorm, condense, fullText, translate } from '../characters/ai.ts';
import { fieldsToCard, normalizeCard, writeCardToPng, type StCard } from '../../shared/stcard.ts';
import type { CharacterFields, CharacterInput, CharacterKind } from '../../shared/types.ts';
import { defaultAvatar } from '../config.ts';
import { friendlyError } from '../llm/errors.ts';

type IdParams = { Params: { id: string } };

function validate(input: Partial<CharacterInput>): string | null {
  if (!input.name?.trim()) return '给角色起个名字';
  if (!input.adult) return '请确认这个角色是成年人';
  return null;
}

// Writes the condensed version in the background when the card is long.
function refreshBrief(id: number): void {
  const c = repo.getCharacter(id);
  if (!c || c.brief || fullText(c).length < BRIEF_THRESHOLD) return;
  condense(c)
    .then((brief) => repo.setBrief(id, brief))
    .catch((err) => console.warn(`精简版生成失败（角色 ${id}）：${err.message}`));
}

export async function characterRoutes(app: FastifyInstance) {
  app.get('/api/characters', () => repo.listCharacters());

  app.get<IdParams>('/api/characters/:id', (req, reply) => {
    return repo.getCharacter(Number(req.params.id)) ?? reply.code(404).send({ error: '找不到这个角色' });
  });

  app.post<{ Body: CharacterInput }>('/api/characters', (req, reply) => {
    const error = validate(req.body ?? {});
    if (error) return reply.code(400).send({ error });
    const c = repo.createCharacter(req.body);
    refreshBrief(c.id);
    return c;
  });

  app.put<IdParams & { Body: CharacterInput }>('/api/characters/:id', (req, reply) => {
    const error = validate(req.body ?? {});
    if (error) return reply.code(400).send({ error });
    const c = repo.updateCharacter(Number(req.params.id), req.body);
    if (!c) return reply.code(404).send({ error: '找不到这个角色' });
    refreshBrief(c.id);
    return c;
  });

  app.delete<IdParams>('/api/characters/:id', (req, reply) => {
    if (!repo.deleteCharacter(Number(req.params.id))) return reply.code(404).send({ error: '找不到这个角色' });
    return { ok: true };
  });

  app.post<IdParams>('/api/characters/:id/copy', (req, reply) => {
    return repo.copyCharacter(Number(req.params.id)) ?? reply.code(404).send({ error: '找不到这个角色' });
  });

  app.post<IdParams>('/api/characters/:id/brief', async (req, reply) => {
    const c = repo.getCharacter(Number(req.params.id));
    if (!c) return reply.code(404).send({ error: '找不到这个角色' });
    try {
      const brief = await condense(c);
      repo.setBrief(c.id, brief);
      return { brief };
    } catch (err) {
      return reply.code(502).send({ error: friendlyError(err) });
    }
  });

  app.post<{ Body: { idea?: string; kind?: CharacterKind; avoid?: string[] } }>(
    '/api/characters/candidates',
    async (req, reply) => {
      const idea = req.body?.idea?.trim();
      if (!idea) return reply.code(400).send({ error: '先写一句描述' });
      try {
        return await brainstorm(idea, req.body.kind === 'persona' ? 'persona' : 'character', req.body.avoid ?? []);
      } catch (err) {
        return reply.code(502).send({ error: friendlyError(err) });
      }
    },
  );

  app.post<{ Body: { fields?: CharacterFields } }>('/api/characters/translate', async (req, reply) => {
    if (!req.body?.fields) return reply.code(400).send({ error: '没有要翻译的内容' });
    try {
      return await translate(req.body.fields);
    } catch (err) {
      return reply.code(502).send({ error: friendlyError(err) });
    }
  });

  app.get<IdParams>('/api/characters/:id/avatar', (req, reply) => {
    const png = repo.readAvatar(Number(req.params.id));
    if (!png) return reply.code(404).send({ error: '没有头像' });
    return reply.type('image/png').header('Cache-Control', 'public, max-age=31536000, immutable').send(png);
  });

  app.get<IdParams & { Querystring: { format?: string } }>('/api/characters/:id/export', (req, reply) => {
    const id = Number(req.params.id);
    const c = repo.getCharacter(id);
    if (!c) return reply.code(404).send({ error: '找不到这个角色' });
    const stored = repo.getCard(id);
    const card = fieldsToCard(c, stored ? normalizeCard(stored) : null) as StCard;
    const filename = encodeURIComponent(c.name);
    if (req.query.format === 'json') {
      return reply
        .header('Content-Disposition', `attachment; filename*=UTF-8''${filename}.json`)
        .type('application/json')
        .send(JSON.stringify(card, null, 2));
    }
    const base = repo.readAvatar(id) ?? defaultAvatar();
    const png = writeCardToPng(new Uint8Array(base), card);
    return reply
      .header('Content-Disposition', `attachment; filename*=UTF-8''${filename}.png`)
      .type('image/png')
      .send(Buffer.from(png));
  });
}
