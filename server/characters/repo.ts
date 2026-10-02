import { mkdirSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { dataDir } from '../config.ts';
import { db } from '../db/index.ts';
import { base64ToBytes, emptyFields, isPng } from '../../shared/stcard.ts';
import type { Character, CharacterFields, CharacterInput, CharacterKind } from '../../shared/types.ts';

interface Row {
  id: number;
  kind: CharacterKind;
  name: string;
  color: string;
  fields: string;
  brief: string;
  adult: number;
  source: Character['source'];
  card: string | null;
  has_avatar: number;
  updated_at: string;
}

const COLORS = ['#4d5f6e', '#8a4b3c', '#5c6e4f', '#6e5a7a', '#7a6340', '#3f5d78', '#8b5a6b', '#4f6b66'];
const avatarDir = dataDir + 'avatars/';
mkdirSync(avatarDir, { recursive: true });

export const avatarPath = (id: number) => `${avatarDir}${id}.png`;

const now = () => new Date().toISOString();

function toCharacter(r: Row): Character {
  const fields: CharacterFields = { ...emptyFields(), ...JSON.parse(r.fields) };
  return {
    ...fields,
    id: r.id,
    kind: r.kind,
    color: r.color,
    avatarUrl: r.has_avatar ? `/api/characters/${r.id}/avatar?v=${encodeURIComponent(r.updated_at)}` : null,
    brief: r.brief,
    adult: !!r.adult,
    source: r.source,
    updatedAt: r.updated_at,
  };
}

function pickFields(input: CharacterInput): CharacterFields {
  const f = emptyFields();
  for (const key of Object.keys(f) as (keyof CharacterFields)[]) f[key] = String(input[key] ?? '').trim();
  return f;
}

function saveAvatar(id: number, avatar: string | null | undefined): number | null {
  if (avatar === undefined) return null;
  if (avatar === null) {
    rmSync(avatarPath(id), { force: true });
    return 0;
  }
  const bytes = base64ToBytes(avatar);
  if (!isPng(bytes)) throw new Error('头像必须是 PNG 图片');
  writeFileSync(avatarPath(id), bytes);
  return 1;
}

export function listCharacters(): Character[] {
  const rows = db.prepare('SELECT * FROM characters ORDER BY updated_at DESC').all() as unknown as Row[];
  return rows.map(toCharacter);
}

export function getCharacter(id: number): Character | null {
  const r = db.prepare('SELECT * FROM characters WHERE id = ?').get(id) as Row | undefined;
  return r ? toCharacter(r) : null;
}

export function getCard(id: number): unknown {
  const r = db.prepare('SELECT card FROM characters WHERE id = ?').get(id) as { card: string | null } | undefined;
  return r?.card ? JSON.parse(r.card) : null;
}

export function readAvatar(id: number): Buffer | null {
  return existsSync(avatarPath(id)) ? readFileSync(avatarPath(id)) : null;
}

export function createCharacter(input: CharacterInput): Character {
  const f = pickFields(input);
  const t = now();
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM characters').get() as { n: number };
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO characters (kind, name, color, fields, brief, adult, source, card, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.kind,
      f.name,
      COLORS[n % COLORS.length],
      JSON.stringify(f),
      input.brief?.trim() ?? '',
      Number(input.adult),
      input.source ?? 'manual',
      input.card ? JSON.stringify(input.card) : null,
      t,
      t,
    );
  const id = Number(lastInsertRowid);
  const has = saveAvatar(id, input.avatar);
  if (has !== null) db.prepare('UPDATE characters SET has_avatar = ? WHERE id = ?').run(has, id);
  return getCharacter(id)!;
}

export function updateCharacter(id: number, input: CharacterInput): Character | null {
  const prev = getCharacter(id);
  if (!prev) return null;
  const f = pickFields(input);
  const has = saveAvatar(id, input.avatar);
  db.prepare(
    `UPDATE characters SET kind = ?, name = ?, fields = ?, brief = ?, adult = ?,
       has_avatar = COALESCE(?, has_avatar), updated_at = ? WHERE id = ?`,
  ).run(input.kind, f.name, JSON.stringify(f), input.brief?.trim() ?? prev.brief, Number(input.adult), has, now(), id);
  return getCharacter(id);
}

export function setBrief(id: number, brief: string): void {
  db.prepare('UPDATE characters SET brief = ? WHERE id = ?').run(brief, id);
}

export function deleteCharacter(id: number): boolean {
  rmSync(avatarPath(id), { force: true });
  return db.prepare('DELETE FROM characters WHERE id = ?').run(id).changes > 0;
}

export function copyCharacter(id: number): Character | null {
  const c = getCharacter(id);
  if (!c) return null;
  const avatar = readAvatar(id);
  return createCharacter({
    ...c,
    name: `${c.name}（副本）`,
    card: getCard(id),
    avatar: avatar ? avatar.toString('base64') : undefined,
  });
}
