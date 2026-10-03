import { db } from '../db/index.ts';
import { getSetting, setSetting } from '../story/repo.ts';
import { BUILTIN_STYLES } from './builtin.ts';
import type { Pov, Style, StyleFields } from '../../shared/types.ts';

interface Row {
  id: number;
  name: string;
  tone: string;
  sample: string;
  rules: string;
  pov: Pov;
  builtin_key: string | null;
  updated_at: string;
}

const now = () => new Date().toISOString();

function toStyle(r: Row): Style {
  return {
    id: r.id,
    name: r.name,
    tone: r.tone,
    sample: r.sample,
    rules: r.rules,
    pov: r.pov,
    builtin: r.builtin_key !== null,
    updatedAt: r.updated_at,
  };
}

export function cleanPov(v: unknown): Pov {
  return v === 'second' || v === 'third' ? v : 'first';
}

// Trimmed fields from any input; text is capped so a pasted novel can't swamp the prompt.
export function cleanFields(input: Partial<StyleFields>): StyleFields {
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  return {
    name: str(input.name, 40),
    tone: str(input.tone, 300),
    sample: str(input.sample, 3000),
    rules: str(input.rules, 1500),
    pov: cleanPov(input.pov),
  };
}

// Adds the shipped styles not added before. A shipped style the reader deleted stays deleted.
export function seedBuiltinStyles(): void {
  const done = new Set<string>(JSON.parse(getSetting('builtinStyles') ?? '[]'));
  const t = now();
  const insert = db.prepare(
    `INSERT INTO styles (name, tone, sample, rules, pov, builtin_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const s of BUILTIN_STYLES) {
    if (done.has(s.key)) continue;
    insert.run(s.name, s.tone, s.sample, s.rules, s.pov, s.key, t, t);
    done.add(s.key);
  }
  setSetting('builtinStyles', JSON.stringify([...done]));
}

// Shipped styles first, in their own order; then the reader's, newest first.
export function listStyles(): Style[] {
  const rows = db
    .prepare('SELECT * FROM styles ORDER BY builtin_key IS NULL, CASE WHEN builtin_key IS NULL THEN 0 ELSE id END, updated_at DESC')
    .all() as unknown as Row[];
  return rows.map(toStyle);
}

export function getStyle(id: number): Style | null {
  const r = db.prepare('SELECT * FROM styles WHERE id = ?').get(id) as Row | undefined;
  return r ? toStyle(r) : null;
}

export function createStyle(f: StyleFields): Style {
  const t = now();
  const { lastInsertRowid } = db
    .prepare('INSERT INTO styles (name, tone, sample, rules, pov, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(f.name, f.tone, f.sample, f.rules, f.pov, t, t);
  return getStyle(Number(lastInsertRowid))!;
}

export function updateStyle(id: number, f: StyleFields): Style | null {
  const { changes } = db
    .prepare('UPDATE styles SET name = ?, tone = ?, sample = ?, rules = ?, pov = ?, updated_at = ? WHERE id = ?')
    .run(f.name, f.tone, f.sample, f.rules, f.pov, now(), id);
  return changes > 0 ? getStyle(id) : null;
}

export function deleteStyle(id: number): boolean {
  return db.prepare('DELETE FROM styles WHERE id = ?').run(id).changes > 0;
}

export function copyStyle(id: number): Style | null {
  const s = getStyle(id);
  return s ? createStyle({ ...s, name: `${s.name}（副本）`.slice(0, 40) }) : null;
}

// The copy a story keeps.
export function snapshotStyle(id: number): StyleFields | null {
  const s = getStyle(id);
  return s ? { name: s.name, tone: s.tone, sample: s.sample, rules: s.rules, pov: s.pov } : null;
}
