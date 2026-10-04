// One story as a file: everything needed to bring it back elsewhere — settings, characters,
// chapters, every version of every beat, and the memory built from them.
import { db, transaction } from '../db/index.ts';
import { chineseNumber } from '../../shared/numerals.ts';
import { bookText } from '../story/prompt.ts';
import { getStory, pickCover } from '../story/repo.ts';
import { addEntries, cleanEntry, cleanSettings, getSettings, listEntries, saveSettings } from '../world/repo.ts';
import { cleanFields } from '../styles/repo.ts';
import type { Author, Pov, StoryFile, StoryFileBranch, StoryState, StyleFields } from '../../shared/types.ts';

interface Row {
  id: number;
  title: string;
  background: string;
  style_json: string;
  pov: Pov;
  protagonist: string;
  opening: string;
  author_note: string;
  cover: string;
  tags: string;
  root_id: number;
  branch_name: string;
  source_story_id: number | null;
  source_beat_id: number | null;
  read_beat_id: number | null;
  read_para: number;
}

const now = () => new Date().toISOString();

function branchOf(r: Row, from: StoryFileBranch['from']): StoryFileBranch {
  const characters = db
    .prepare('SELECT name, summary, card, example, at_start FROM story_characters WHERE story_id = ? ORDER BY sort')
    .all(r.id) as unknown as { name: string; summary: string; card: string; example: string; at_start: number }[];
  const chapters = db
    .prepare('SELECT no, name, scene, first_seq AS firstSeq FROM chapters WHERE story_id = ? ORDER BY no')
    .all(r.id) as unknown as StoryFileBranch['chapters'];
  const beats = db
    .prepare(
      `SELECT b.id, b.seq, b.author, b.text, b.version, b.created_at, s.state FROM beats b
       LEFT JOIN beat_states s ON s.beat_id = b.id WHERE b.story_id = ? ORDER BY b.seq`,
    )
    .all(r.id) as unknown as {
    id: number;
    seq: number;
    author: Author;
    text: string;
    version: number;
    created_at: string;
    state: string | null;
  }[];
  const versions = db.prepare('SELECT text FROM beat_versions WHERE beat_id = ? ORDER BY id');
  const summaries = db
    .prepare('SELECT kind, from_seq AS fromSeq, to_seq AS toSeq, text FROM summaries WHERE story_id = ? ORDER BY id')
    .all(r.id) as unknown as StoryFileBranch['summaries'];
  const read = beats.find((b) => b.id === r.read_beat_id);
  return {
    name: r.branch_name,
    from,
    background: r.background,
    writingStyle: r.style_json ? JSON.parse(r.style_json) : null,
    pov: r.pov,
    protagonist: r.protagonist,
    opening: r.opening,
    authorNote: r.author_note,
    characters: characters.map(({ at_start, ...c }) => ({ ...c, atStart: !!at_start })),
    chapters: chapters.map((c) => ({ ...c })),
    beats: beats.map((b) => ({
      seq: b.seq,
      author: b.author,
      text: b.text,
      versions: (versions.all(b.id) as { text: string }[]).map((v) => v.text),
      version: b.version,
      state: b.state ? JSON.parse(b.state) : null,
      createdAt: b.created_at,
    })),
    summaries: summaries.map((s) => ({ ...s })),
    read: read ? { seq: read.seq, para: r.read_para } : null,
    world: { entries: listEntries(r.id).map(({ id: _, ...e }) => e), settings: getSettings(r.id) },
  };
}

// The whole story with all its branches, or with `branchOnly` just this branch as a story of its own.
export function exportStory(id: number, branchOnly: boolean): StoryFile | null {
  const self = db.prepare('SELECT * FROM stories WHERE id = ?').get(id) as Row | undefined;
  if (!self) return null;
  const rows = branchOnly
    ? [self]
    : (db.prepare('SELECT * FROM stories WHERE root_id = ? ORDER BY id = root_id DESC, id').all(self.root_id) as unknown as Row[]);
  const index = new Map(rows.map((r, i) => [r.id, i]));
  const seqOf = db.prepare('SELECT seq FROM beats WHERE id = ?');
  const branches = rows.map((r) => {
    const parent = r.source_story_id === null ? undefined : index.get(r.source_story_id);
    const point = r.source_beat_id === null ? undefined : (seqOf.get(r.source_beat_id) as { seq: number } | undefined);
    const from = parent !== undefined && point && !branchOnly ? { branch: parent, seq: point.seq } : null;
    return branchOf(r, from);
  });
  if (branchOnly) branches[0].name = '主线';
  return {
    format: 'yimeng-story',
    version: 1,
    exportedAt: now(),
    title: self.title,
    cover: self.cover,
    tags: JSON.parse(self.tags),
    branches,
  };
}

// ---------- import ----------

const str = (v: unknown, max = 200_000) => (typeof v === 'string' ? v.slice(0, max) : '');
const int = (v: unknown, min = 0) => (Number.isInteger(v) && (v as number) >= min ? (v as number) : null);
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').map((x) => str(x, 2000)) : []);

function cleanState(v: unknown): StoryState | null {
  if (!v || typeof v !== 'object') return null;
  const s = v as Record<string, unknown>;
  return {
    time: str(s.time, 200),
    place: str(s.place, 200),
    present: strs(s.present),
    people: strs(s.people),
    relations: strs(s.relations),
    open: strs(s.open),
    items: strs(s.items),
    facts: strs(s.facts),
    hidden: strs(s.hidden),
  };
}

// Files from before styles have none.
function cleanStyle(v: unknown): StyleFields | null {
  if (!v || typeof v !== 'object') return null;
  const s = cleanFields(v as Partial<StyleFields>);
  return s.name && s.sample ? s : null;
}

const bad = () => new Error('这个文件不是一梦导出的故事，或者已经损坏');

// Checks a parsed file and keeps only what we understand.
function clean(input: unknown): StoryFile {
  const f = input as Partial<StoryFile> | null;
  if (!f || f.format !== 'yimeng-story') throw bad();
  if (typeof f.version !== 'number' || f.version > 1) throw new Error('这个故事来自更新版本的一梦，请先更新程序');
  if (!Array.isArray(f.branches) || f.branches.length === 0) throw bad();
  const branches = f.branches.map((b, i): StoryFileBranch => {
    if (!b || typeof b !== 'object' || !Array.isArray(b.beats) || !Array.isArray(b.chapters)) throw bad();
    const beats = b.beats.map((x) => {
      const seq = int(x?.seq, 1);
      if (seq === null || (x.author !== 'user' && x.author !== 'ai') || typeof x.text !== 'string') throw bad();
      const versions = strs(x.versions);
      return {
        seq,
        author: x.author,
        text: str(x.text),
        versions,
        version: Math.min(int(x.version) ?? 0, Math.max(0, versions.length - 1)),
        state: cleanState(x.state),
        createdAt: str(x.createdAt, 40) || now(),
      };
    });
    if (new Set(beats.map((x) => x.seq)).size !== beats.length) throw bad();
    const chapters = b.chapters
      .map((c) => ({ no: int(c?.no, 1), name: str(c?.name, 200), scene: str(c?.scene, 500), firstSeq: int(c?.firstSeq, 1) }))
      .filter((c): c is StoryFileBranch['chapters'][number] => c.no !== null && c.firstSeq !== null);
    if (chapters.length === 0) chapters.push({ no: 1, name: '', scene: '', firstSeq: 1 });
    const from = b.from && int(b.from.branch) !== null && b.from.branch < i && int(b.from.seq, 1) !== null ? b.from : null;
    const read = b.read && int(b.read.seq, 1) !== null ? { seq: b.read.seq, para: int(b.read.para) ?? 0 } : null;
    return {
      name: str(b.name, 40) || (i === 0 ? '主线' : `分支${chineseNumber(i)}`),
      from: from ? { branch: from.branch, seq: from.seq } : null,
      background: str(b.background),
      writingStyle: cleanStyle(b.writingStyle),
      pov: b.pov === 'first' || b.pov === 'third' ? b.pov : 'second',
      protagonist: str(b.protagonist),
      opening: str(b.opening),
      authorNote: str(b.authorNote),
      characters: (Array.isArray(b.characters) ? b.characters : [])
        .map((c) => ({
          name: str(c?.name, 200),
          summary: str(c?.summary),
          card: str(c?.card),
          example: str(c?.example),
          // Files from before this field: every character on stage, as they were.
          atStart: c?.atStart !== false,
        }))
        .filter((c) => c.name),
      chapters,
      beats,
      summaries: (Array.isArray(b.summaries) ? b.summaries : [])
        .map((s) => ({
          kind: s?.kind === 'synopsis' ? ('synopsis' as const) : ('chapter' as const),
          fromSeq: int(s?.fromSeq) ?? -1,
          toSeq: int(s?.toSeq) ?? -1,
          text: str(s?.text),
        }))
        .filter((s) => s.fromSeq >= 0 && s.toSeq >= 0),
      read,
      world: {
        entries: (Array.isArray(b.world?.entries) ? b.world.entries : []).map(cleanEntry),
        settings: cleanSettings(b.world?.settings ?? {}),
      },
    };
  });
  return {
    format: 'yimeng-story',
    version: 1,
    exportedAt: str(f.exportedAt, 40),
    title: str(f.title, 200).trim() || '导入的故事',
    cover: /^#[0-9a-f]{6}$/i.test(str(f.cover)) ? str(f.cover) : pickCover(),
    tags: strs(f.tags),
    branches,
  };
}

// Adds the story from a file as a new story; nothing existing is touched. Returns the id to open.
export function importStory(input: unknown): number {
  const file = clean(input);
  return transaction(() => {
    const t = now();
    const ids: number[] = [];
    const beatIds: Map<number, number>[] = [];
    const addStory = db.prepare(
      `INSERT INTO stories (title, background, style_json, pov, protagonist, opening, author_note, cover, tags,
         branch_name, source_story_id, source_beat_id, created_at, active_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const addChar = db.prepare(
      'INSERT INTO story_characters (story_id, name, summary, card, example, at_start, sort) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    const addChapter = db.prepare('INSERT INTO chapters (story_id, no, name, scene, first_seq) VALUES (?, ?, ?, ?, ?)');
    const addBeat = db.prepare('INSERT INTO beats (story_id, seq, author, text, version, created_at) VALUES (?, ?, ?, ?, ?, ?)');
    const addVersion = db.prepare('INSERT INTO beat_versions (beat_id, text, created_at) VALUES (?, ?, ?)');
    const addState = db.prepare('INSERT INTO beat_states (beat_id, state, created_at) VALUES (?, ?, ?)');
    const addSummary = db.prepare(
      'INSERT INTO summaries (story_id, kind, from_seq, to_seq, text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    );

    file.branches.forEach((b, i) => {
      const parent = b.from ? ids[b.from.branch] : null;
      const point = b.from ? (beatIds[b.from.branch].get(b.from.seq) ?? null) : null;
      const id = Number(
        addStory.run(
          file.title,
          b.background,
          b.writingStyle ? JSON.stringify(b.writingStyle) : '',
          b.pov,
          b.protagonist,
          b.opening,
          b.authorNote,
          file.cover,
          JSON.stringify(file.tags),
          b.name,
          parent,
          point,
          t,
          t,
        ).lastInsertRowid,
      );
      ids.push(id);
      b.characters.forEach((c, n) => addChar.run(id, c.name, c.summary, c.card, c.example, c.atStart ? 1 : 0, n));
      for (const c of b.chapters) addChapter.run(id, c.no, c.name, c.scene, c.firstSeq);
      const map = new Map<number, number>();
      for (const x of b.beats) {
        const beatId = Number(addBeat.run(id, x.seq, x.author, x.text, x.versions.length > 1 ? x.version : 0, x.createdAt).lastInsertRowid);
        map.set(x.seq, beatId);
        if (x.versions.length > 1) for (const v of x.versions) addVersion.run(beatId, v, x.createdAt);
        if (x.state) addState.run(beatId, JSON.stringify(x.state), t);
      }
      beatIds.push(map);
      for (const s of b.summaries) addSummary.run(id, s.kind, s.fromSeq, s.toSeq, s.text, t);
      if (b.world) {
        addEntries(id, b.world.entries);
        saveSettings(id, b.world.settings);
      }
      const read = b.read ? map.get(b.read.seq) : undefined;
      if (read) db.prepare('UPDATE stories SET read_beat_id = ?, read_para = ? WHERE id = ?').run(read, b.read!.para, id);
    });
    db.prepare('UPDATE stories SET root_id = ? WHERE id IN (' + ids.map(() => '?').join(',') + ')').run(ids[0], ...ids);
    return ids[0];
  });
}

// ---------- plain text ----------

// One branch as a plain-text book, for reading elsewhere.
export function storyText(id: number): string | null {
  const story = getStory(id);
  if (!story) return null;
  const lines = [`《${story.title}》`];
  if (story.branchCount > 1) lines.push(story.branchName);
  for (const [i, ch] of story.chapters.entries()) {
    const end = story.chapters[i + 1]?.firstSeq ?? Number.MAX_SAFE_INTEGER;
    lines.push('', '', `第${chineseNumber(ch.no)}章${ch.name ? ` · ${ch.name}` : ''}`, '');
    for (const b of story.beats.filter((b) => b.seq >= ch.firstSeq && b.seq < end)) {
      for (const p of bookText(story, b).split('\n').filter((p) => p.trim())) lines.push(`　　${p.trim()}`);
    }
  }
  return lines.join('\n') + '\n';
}
