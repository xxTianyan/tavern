// The access password. Kept in data/auth.json rather than the database, so it belongs to this
// machine and is not carried along by backups (like config.json).
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { dataDir } from './config.ts';

interface AuthFile {
  password: string | null; // "salt:hash", scrypt
  sessions: string[]; // sha256 of each signed-in device's token, newest first
}

const file = dataDir + 'auth.json';
const COOKIE = 'tavern_session';
const MAX_SESSIONS = 20;
export const MIN_PASSWORD = 4;

function load(): AuthFile {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    return { password: raw.password ?? null, sessions: Array.isArray(raw.sessions) ? raw.sessions : [] };
  } catch {
    return { password: null, sessions: [] };
  }
}

function save(a: AuthFile): void {
  writeFileSync(file, JSON.stringify(a, null, 2));
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 32).toString('hex')}`;
}

function checkPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  return timingSafeEqual(scryptSync(password, salt, 32), Buffer.from(hash, 'hex'));
}

function tokenOf(req: FastifyRequest): string | null {
  const m = (req.headers.cookie ?? '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return m ? m[1] : null;
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

// The computer running Tavern can always get in. In development the Vite proxy forwards phones'
// requests from localhost too, so the forwarded address (the last hop it added) decides.
export function isLocal(req: FastifyRequest): boolean {
  if (!LOOPBACK.has(req.socket.remoteAddress ?? '')) return false;
  const fwd = req.headers['x-forwarded-for'];
  if (!fwd) return true;
  const last = String(fwd).split(',').pop()!.trim();
  return LOOPBACK.has(last);
}

export function hasPassword(): boolean {
  return load().password !== null;
}

export function signedIn(req: FastifyRequest): boolean {
  const token = tokenOf(req);
  return !!token && load().sessions.includes(sha(token));
}

// Signs this device in for a year.
function startSession(reply: FastifyReply, a: AuthFile): void {
  const token = randomBytes(32).toString('base64url');
  a.sessions = [sha(token), ...a.sessions].slice(0, MAX_SESSIONS);
  save(a);
  reply.header('Set-Cookie', `${COOKIE}=${token}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`);
}

export function setup(reply: FastifyReply, password: string): string | null {
  const a = load();
  if (a.password) return '已经设置过密码了';
  if (password.length < MIN_PASSWORD) return `密码至少 ${MIN_PASSWORD} 位`;
  a.password = hashPassword(password);
  a.sessions = [];
  startSession(reply, a);
  return null;
}

export async function login(reply: FastifyReply, password: string): Promise<string | null> {
  const a = load();
  if (!a.password) return '还没有设置密码';
  if (!checkPassword(password, a.password)) {
    // Slows down guessing.
    await new Promise((r) => setTimeout(r, 1000));
    return '密码不对';
  }
  startSession(reply, a);
  return null;
}

// Changing the password signs out every other device.
export function changePassword(req: FastifyRequest, reply: FastifyReply, current: string, next: string): string | null {
  const a = load();
  if (a.password && !checkPassword(current, a.password)) return '原密码不对';
  if (next.length < MIN_PASSWORD) return `新密码至少 ${MIN_PASSWORD} 位`;
  a.password = hashPassword(next);
  a.sessions = [];
  startSession(reply, a);
  return null;
}

// For `npm run reset-password`, run on the computer itself.
export function resetPassword(): void {
  save({ password: null, sessions: [] });
}

export function guard(req: FastifyRequest): 'ok' | 'setup' | 'login' {
  if (isLocal(req) || signedIn(req)) return 'ok';
  return hasPassword() ? 'login' : 'setup';
}
