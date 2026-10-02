import { readFileSync } from 'node:fs';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { changePassword, guard, hasPassword, isLocal, login, MIN_PASSWORD, setup } from '../auth.ts';
import { rootDir } from '../config.ts';

type PasswordBody = { Body: { password?: string; current?: string } };

// Open to everyone: signing in, and which build is being served.
const PUBLIC = ['/api/auth', '/api/version'];

// Added on the root app so it covers every API route. The page and its scripts stay public; they
// hold no data.
export async function passwordCheck(req: FastifyRequest, reply: FastifyReply) {
  const path = req.url.split('?')[0];
  if (!path.startsWith('/api/') || PUBLIC.some((p) => path === p || path.startsWith(p + '/'))) return;
  const state = guard(req);
  if (state !== 'ok') return reply.code(401).send({ error: '需要访问密码', auth: state });
}

export async function authRoutes(app: FastifyInstance) {
  app.get('/api/auth', (req) => ({ state: guard(req), local: isLocal(req), hasPassword: hasPassword(), min: MIN_PASSWORD }));

  app.post<PasswordBody>('/api/auth/setup', (req, reply) => {
    const error = setup(reply, String(req.body?.password ?? ''));
    return error ? reply.code(400).send({ error }) : { ok: true };
  });

  app.post<PasswordBody>('/api/auth/login', async (req, reply) => {
    const error = await login(reply, String(req.body?.password ?? ''));
    return error ? reply.code(400).send({ error }) : { ok: true };
  });

  app.put<PasswordBody>('/api/auth/password', (req, reply) => {
    if (guard(req) !== 'ok') return reply.code(401).send({ error: '需要访问密码', auth: guard(req) });
    const error = changePassword(req, reply, String(req.body?.current ?? ''), String(req.body?.password ?? ''));
    return error ? reply.code(400).send({ error }) : { ok: true };
  });

  // The build id written by `npm run build`; the app reloads itself when it changes.
  app.get('/api/version', (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
    try {
      return JSON.parse(readFileSync(rootDir + 'dist/version.json', 'utf8'));
    } catch {
      return { id: 'dev' };
    }
  });
}
