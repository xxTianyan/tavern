// A story's world book: its entries and scan settings. Each branch has its own copy.
import { db, transaction } from '../db/index.ts';
import { DEFAULT_WORLD_SETTINGS } from '../../shared/worldbook.ts';
import type { WorldEntry, WorldEntryInput, WorldLogic, WorldSettings } from '../../shared/types.ts';

interface Row {
  id: number;
  title: string;
  keys: string;
  secondary_keys: string;
  logic: WorldLogic;
  content: string;
  constant: number;
  enabled: number;
  case_sensitive: number;
  sort_order: number;
  source: string;
  extra: string;
}

const LOGICS: WorldLogic[] = ['and_any', 'and_all', 'not_any', 'not_all'];

function toEntry(r: Row): WorldEntry {
  return {
    id: r.id,
    title: r.title,
    keys: JSON.parse(r.keys),
    secondaryKeys: JSON.parse(r.secondary_keys),
    logic: r.logic,
    content: r.content,
    constant: !!r.constant,
    enabled: !!r.enabled,
    caseSensitive: !!r.case_sensitive,
    order: r.sort_order,
    source: r.source,
    extra: JSON.parse(r.extra),
  };
}

// Trims and bounds whatever a client or file sent.
export function cleanEntry(e: Partial<WorldEntryInput>): WorldEntryInput {
  const keys = (v: unknown) =>
    (Array.isArray(v) ? v : []).map((k) => String(k).trim().slice(0, 200)).filter(Boolean).slice(0, 50);
  const order = Math.round(Number(e.order));
  return {
    title: String(e.title ?? '').trim().slice(0, 200),
    keys: keys(e.keys),
    secondaryKeys: keys(e.secondaryKeys),
    logic: LOGICS.includes(e.logic as WorldLogic) ? (e.logic as WorldLogic) : 'and_any',
    content: String(e.content ?? '').trim().slice(0, 20000),
    constant: !!e.constant,
    enabled: e.enabled !== false,
    caseSensitive: !!e.caseSensitive,
    order: Number.isFinite(order) ? Math.max(-9999, Math.min(9999, order)) : 100,
    source: String(e.source ?? '').trim().slice(0, 200),
    extra: e.extra && typeof e.extra === 'object' && !Array.isArray(e.extra) ? e.extra : {},
  };
}

export function listEntries(storyId: number): WorldEntry[] {
  const rows = db.prepare('SELECT * FROM world_entries WHERE story_id = ? ORDER BY id').all(storyId) as unknown as Row[];
  return rows.map(toEntry);
}

export function getEntry(storyId: number, id: number): WorldEntry | null {
  const r = db.prepare('SELECT * FROM world_entries WHERE story_id = ? AND id = ?').get(storyId, id) as Row | undefined;
  return r ? toEntry(r) : null;
}

export function addEntries(storyId: number, entries: Partial<WorldEntryInput>[]): number[] {
  return transaction(() => {
    const insert = db.prepare(
      `INSERT INTO world_entries (story_id, title, keys, secondary_keys, logic, content, constant, enabled,
         case_sensitive, sort_order, source, extra, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const t = new Date().toISOString();
    return entries.map((raw) => {
      const e = cleanEntry(raw);
      return Number(
        insert.run(
          storyId,
          e.title,
          JSON.stringify(e.keys),
          JSON.stringify(e.secondaryKeys),
          e.logic,
          e.content,
          Number(e.constant),
          Number(e.enabled),
          Number(e.caseSensitive),
          e.order,
          e.source,
          JSON.stringify(e.extra),
          t,
        ).lastInsertRowid,
      );
    });
  });
}

export function updateEntry(storyId: number, id: number, raw: Partial<WorldEntryInput>): WorldEntry | null {
  const old = getEntry(storyId, id);
  if (!old) return null;
  const e = cleanEntry({ ...old, ...raw });
  db.prepare(
    `UPDATE world_entries SET title = ?, keys = ?, secondary_keys = ?, logic = ?, content = ?, constant = ?, enabled = ?,
       case_sensitive = ?, sort_order = ?, source = ?, extra = ? WHERE story_id = ? AND id = ?`,
  ).run(
    e.title,
    JSON.stringify(e.keys),
    JSON.stringify(e.secondaryKeys),
    e.logic,
    e.content,
    Number(e.constant),
    Number(e.enabled),
    Number(e.caseSensitive),
    e.order,
    e.source,
    JSON.stringify(e.extra),
    storyId,
    id,
  );
  return getEntry(storyId, id);
}

export function deleteEntry(storyId: number, id: number): boolean {
  return db.prepare('DELETE FROM world_entries WHERE story_id = ? AND id = ?').run(storyId, id).changes > 0;
}

// Removes every entry, or only those that came from `source`.
export function clearEntries(storyId: number, source?: string): number {
  return Number(
    source === undefined
      ? db.prepare('DELETE FROM world_entries WHERE story_id = ?').run(storyId).changes
      : db.prepare('DELETE FROM world_entries WHERE story_id = ? AND source = ?').run(storyId, source).changes,
  );
}

export function getSettings(storyId: number): WorldSettings {
  const r = db.prepare('SELECT world_settings FROM stories WHERE id = ?').get(storyId) as { world_settings: string } | undefined;
  return cleanSettings(r ? JSON.parse(r.world_settings) : {});
}

export function cleanSettings(s: Partial<WorldSettings>): WorldSettings {
  const num = (v: unknown, min: number, max: number, def: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def;
  };
  return {
    scanDepth: num(s.scanDepth, 1, 20, DEFAULT_WORLD_SETTINGS.scanDepth),
    budget: num(s.budget, 200, 8000, DEFAULT_WORLD_SETTINGS.budget),
    recursive: s.recursive === undefined ? DEFAULT_WORLD_SETTINGS.recursive : !!s.recursive,
  };
}

export function saveSettings(storyId: number, s: Partial<WorldSettings>): WorldSettings {
  const clean = cleanSettings({ ...getSettings(storyId), ...s });
  db.prepare('UPDATE stories SET world_settings = ? WHERE id = ?').run(JSON.stringify(clean), storyId);
  return clean;
}

// Gives a copied story (branch or duplicate) the same world book.
export function copyWorld(fromStory: number, toStory: number): void {
  db.prepare(
    `INSERT INTO world_entries (story_id, title, keys, secondary_keys, logic, content, constant, enabled, case_sensitive,
       sort_order, source, extra, created_at)
     SELECT ?, title, keys, secondary_keys, logic, content, constant, enabled, case_sensitive, sort_order, source, extra,
       created_at FROM world_entries WHERE story_id = ? ORDER BY id`,
  ).run(toStory, fromStory);
  db.prepare('UPDATE stories SET world_settings = (SELECT world_settings FROM stories WHERE id = ?) WHERE id = ?').run(
    fromStory,
    toStory,
  );
}
