// SillyTavern world books in and out. Reads a world book file (World Info JSON), the
// character_book inside a character card, or a whole card that carries one.
import type { WorldEntryInput, WorldLogic, WorldSettings } from './types.ts';

export const DEFAULT_WORLD_SETTINGS: WorldSettings = { scanDepth: 3, budget: 2000, recursive: true };

// SillyTavern's selectiveLogic numbers.
const LOGIC: WorldLogic[] = ['and_any', 'not_all', 'not_any', 'and_all'];

// Fields we map ourselves; everything else is kept in `extra` for export.
const MAPPED = new Set([
  'key', 'keys', 'keysecondary', 'secondary_keys', 'comment', 'name', 'content', 'constant', 'disable', 'enabled',
  'order', 'insertion_order', 'caseSensitive', 'case_sensitive', 'selective', 'selectiveLogic', 'uid', 'id',
  'displayIndex',
]);

type Raw = Record<string, unknown>;

const isObj = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);

function keyList(v: unknown): string[] {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,，、]/) : [];
  return list.map((k) => String(k).trim()).filter(Boolean);
}

function entryFrom(e: Raw, source: string): WorldEntryInput {
  const ext = isObj(e.extensions) ? e.extensions : {};
  const logicNo = Number(e.selectiveLogic ?? ext.selectiveLogic ?? 0);
  const selective = e.selective !== false;
  const extra: Raw = {};
  for (const [k, v] of Object.entries(e)) if (!MAPPED.has(k) && k !== 'extensions') extra[k] = v;
  // A card's character_book names positions in words and keeps SillyTavern's own fields under extensions.
  if (typeof extra.position === 'string') extra.position = extra.position === 'after_char' ? 1 : 0;
  Object.assign(extra, ext);
  return {
    title: String(e.comment ?? e.name ?? '').trim(),
    keys: keyList(e.key ?? e.keys),
    secondaryKeys: selective ? keyList(e.keysecondary ?? e.secondary_keys) : [],
    logic: LOGIC[logicNo] ?? 'and_any',
    content: String(e.content ?? ''),
    constant: !!e.constant,
    enabled: e.disable !== undefined ? !e.disable : e.enabled !== false,
    caseSensitive: !!(e.caseSensitive ?? e.case_sensitive),
    order: Number.isFinite(Number(e.order ?? e.insertion_order)) ? Number(e.order ?? e.insertion_order) : 100,
    source,
    extra,
  };
}

// Returns the entries of any supported file, or throws a message for the reader.
export function parseWorldBook(json: unknown, fallbackName = ''): { name: string; entries: WorldEntryInput[] } {
  if (!isObj(json)) throw new Error('读不懂这个文件，请选择 SillyTavern 的世界书或角色卡');
  // A character card: use the book inside it.
  const data = isObj(json.data) ? json.data : null;
  if (data && (data.character_book !== undefined || json.spec)) {
    const book = data.character_book;
    if (!isObj(book)) throw new Error('这张角色卡里没有世界书');
    return parseWorldBook(book, String(book.name || data.name || fallbackName));
  }
  if (json.character_book !== undefined && json.entries === undefined) {
    if (!isObj(json.character_book)) throw new Error('这张角色卡里没有世界书');
    return parseWorldBook(json.character_book, String(json.name || fallbackName));
  }
  const raw = json.entries;
  const list = Array.isArray(raw) ? raw : isObj(raw) ? Object.values(raw) : null;
  if (!list) throw new Error('读不懂这个文件，请选择 SillyTavern 的世界书或角色卡');
  const name = String(json.name || fallbackName).trim();
  const entries = list
    .filter(isObj)
    .sort((a, b) => Number(a.displayIndex ?? a.uid ?? a.id ?? 0) - Number(b.displayIndex ?? b.uid ?? b.id ?? 0))
    .map((e) => entryFrom(e, name))
    .filter((e) => e.content.trim() || e.keys.length > 0);
  if (entries.length === 0) throw new Error('这个世界书是空的');
  return { name, entries };
}

// A SillyTavern World Info file.
export function toStWorldBook(entries: WorldEntryInput[], name: string): Raw {
  const out: Record<string, Raw> = {};
  entries.forEach((e, i) => {
    out[String(i)] = {
      // Defaults SillyTavern expects, then whatever came in with the entry, then our fields.
      vectorized: false,
      addMemo: true,
      position: 0,
      excludeRecursion: false,
      preventRecursion: false,
      delayUntilRecursion: false,
      probability: 100,
      useProbability: true,
      depth: 4,
      group: '',
      groupOverride: false,
      groupWeight: 100,
      scanDepth: null,
      matchWholeWords: null,
      useGroupScoring: null,
      automationId: '',
      role: null,
      sticky: 0,
      cooldown: 0,
      delay: 0,
      ...(e.extra ?? {}),
      uid: i,
      displayIndex: i,
      key: e.keys,
      keysecondary: e.secondaryKeys,
      comment: e.title,
      content: e.content,
      constant: e.constant,
      selective: e.secondaryKeys.length > 0,
      selectiveLogic: LOGIC.indexOf(e.logic),
      order: e.order,
      disable: !e.enabled,
      caseSensitive: e.caseSensitive,
    };
  });
  return { name, entries: out };
}
