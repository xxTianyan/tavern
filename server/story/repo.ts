import { db, transaction } from '../db/index.ts';
import { chineseNumber } from '../../shared/numerals.ts';
import { copyMemory, invalidateFrom } from '../memory/repo.ts';
import { copyWorld } from '../world/repo.ts';
import type {
  Author,
  BranchInfo,
  Beat,
  Chapter,
  Pov,
  StoryCharacter,
  StoryDetail,
  StoryPatch,
  StorySummary,
  StyleFields,
} from '../../shared/types.ts';

interface StoryRow {
  id: number;
  title: string;
  background: string;
  style_json: string;
  pov: Pov;
  protagonist_id: number | null;
  protagonist: string;
  opening: string;
  author_note: string;
  cover: string;
  tags: string;
  favorite: number;
  archived: number;
  read_beat_id: number | null;
  read_para: number;
  active_at: string;
  root_id: number;
  branch_name: string;
  source_beat_id: number | null;
}

// Spine colors for new books, picked in turn.
const COVERS = ['#4d5f6e', '#8a4b3c', '#5c6e4f', '#6e5a7a', '#7a6340', '#3f5d78', '#8b5a6b', '#4f6b66'];

const now = () => new Date().toISOString();

// Everything needed to create a story; characters are already snapshotted from the library.
export interface StorySeed {
  title: string;
  background: string;
  writingStyle: StyleFields | null;
  pov: Pov;
  protagonistId: number | null;
  protagonist: string;
  opening: string;
  characters: StoryCharacter[];
  chapter: { name: string; scene: string };
}
export function pickCover(): string {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM stories').get() as { n: number };
  return COVERS[n % COVERS.length];
}

interface BeatRow {
  id: number;
  seq: number;
  author: Author;
  text: string;
  version: number;
  n: number;
}

function toBeat(b: BeatRow): Beat {
  return { id: b.id, seq: b.seq, author: b.author, text: b.text, versions: Math.max(1, b.n), version: b.version };
}

function storyRow(id: number): StoryRow | undefined {
  return db.prepare('SELECT * FROM stories WHERE id = ?').get(id) as StoryRow | undefined;
}

function chapterLabel(storyId: number): string {
  const ch = db.prepare('SELECT no, name FROM chapters WHERE story_id = ? ORDER BY no DESC LIMIT 1').get(storyId) as
    | { no: number; name: string }
    | undefined;
  return ch ? `第${chineseNumber(ch.no)}章 · ${ch.name}` : '';
}

// One entry per story family, showing its most recently read branch.
export function listStories(): StorySummary[] {
  const rows = db.prepare('SELECT * FROM stories ORDER BY active_at DESC').all() as unknown as StoryRow[];
  const lastAi = db.prepare("SELECT text FROM beats WHERE story_id = ? AND author = 'ai' ORDER BY seq DESC LIMIT 1");
  const families = new Map<number, StoryRow[]>();
  for (const r of rows) families.set(r.root_id, [...(families.get(r.root_id) ?? []), r]);
  return [...families.values()].map((members) => {
    const latest = members[0];
    const root = members.find((m) => m.id === m.root_id) ?? latest;
    const last = lastAi.get(latest.id) as { text: string } | undefined;
    const paragraphs = last?.text.split('\n').filter(Boolean) ?? [];
    return {
      id: root.id,
      openId: latest.id,
      branchCount: members.length,
      title: root.title,
      cover: root.cover,
      tags: JSON.parse(root.tags),
      favorite: !!root.favorite,
      archived: !!root.archived,
      chapter: chapterLabel(latest.id),
      lastLine: paragraphs[paragraphs.length - 1] ?? latest.opening,
      activeAt: latest.active_at,
    };
  });
}

export function listBranches(id: number): BranchInfo[] {
  const r = storyRow(id);
  if (!r) return [];
  const rows = db
    .prepare(
      `SELECT s.id, s.branch_name, s.active_at, (SELECT seq FROM beats WHERE id = s.source_beat_id) AS from_seq,
         (SELECT COUNT(*) FROM beats WHERE story_id = s.id) AS beats
       FROM stories s WHERE s.root_id = ? ORDER BY s.id`,
    )
    .all(r.root_id) as unknown as { id: number; branch_name: string; active_at: string; from_seq: number | null; beats: number }[];
  return rows.map((b) => ({
    id: b.id,
    name: b.branch_name,
    fromSeq: b.from_seq,
    chapter: chapterLabel(b.id),
    beats: b.beats,
    activeAt: b.active_at,
  }));
}

function familySize(rootId: number): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM stories WHERE root_id = ?').get(rootId) as { n: number }).n;
}

// 分支一, 分支二, … skipping names already used in the family.
function nextBranchName(rootId: number): string {
  const used = new Set(
    (db.prepare('SELECT branch_name FROM stories WHERE root_id = ?').all(rootId) as { branch_name: string }[]).map(
      (r) => r.branch_name,
    ),
  );
  for (let n = 1; ; n++) {
    const name = `分支${chineseNumber(n)}`;
    if (!used.has(name)) return name;
  }
}

export function getStory(id: number): StoryDetail | null {
  const r = storyRow(id);
  if (!r) return null;
  const characters = db
    .prepare('SELECT template_id, name, summary, card, example, at_start FROM story_characters WHERE story_id = ? ORDER BY sort')
    .all(id) as unknown as {
    template_id: number | null;
    name: string;
    summary: string;
    card: string;
    example: string;
    at_start: number;
  }[];
  const chapters = (
    db.prepare('SELECT id, no, name, scene, first_seq FROM chapters WHERE story_id = ? ORDER BY no').all(id) as unknown as {
      id: number;
      no: number;
      name: string;
      scene: string;
      first_seq: number;
    }[]
  ).map((c): Chapter => ({ id: c.id, no: c.no, name: c.name, scene: c.scene, firstSeq: c.first_seq }));
  const beats = db
    .prepare(
      `SELECT b.id, b.seq, b.author, b.text, b.version,
         (SELECT COUNT(*) FROM beat_versions v WHERE v.beat_id = b.id) AS n
       FROM beats b WHERE b.story_id = ? ORDER BY b.seq`,
    )
    .all(id) as unknown as BeatRow[];
  return {
    id: r.id,
    rootId: r.root_id,
    branchName: r.branch_name,
    branchCount: familySize(r.root_id),
    title: r.title,
    background: r.background,
    writingStyle: r.style_json ? JSON.parse(r.style_json) : null,
    pov: r.pov,
    protagonistId: r.protagonist_id,
    protagonist: r.protagonist,
    opening: r.opening,
    authorNote: r.author_note,
    tags: JSON.parse(r.tags),
    characters: characters.map((c) => ({
      templateId: c.template_id,
      name: c.name,
      summary: c.summary,
      card: c.card,
      example: c.example,
      atStart: !!c.at_start,
    })),
    chapters,
    beats: beats.map(toBeat),
    readBeatId: r.read_beat_id,
    readPara: r.read_para,
  };
}

export function createStory(seed: StorySeed): number {
  return transaction(() => {
    const t = now();
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO stories (title, background, style_json, pov, protagonist_id, protagonist, opening, cover,
           created_at, active_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        seed.title,
        seed.background,
        seed.writingStyle ? JSON.stringify(seed.writingStyle) : '',
        seed.pov,
        seed.protagonistId,
        seed.protagonist,
        seed.opening,
        pickCover(),
        t,
        t,
      );
    const id = Number(lastInsertRowid);
    const addChar = db.prepare(
      `INSERT INTO story_characters (story_id, template_id, name, summary, card, example, at_start, sort)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    seed.characters.forEach((c, i) =>
      addChar.run(id, c.templateId, c.name, c.summary, c.card, c.example, c.atStart ? 1 : 0, i),
    );
    db.prepare('INSERT INTO chapters (story_id, no, name, scene, first_seq) VALUES (?, 1, ?, ?, 1)').run(
      id,
      seed.chapter.name,
      seed.chapter.scene,
    );
    db.prepare("UPDATE stories SET root_id = id, branch_name = '主线' WHERE id = ?").run(id);
    return id;
  });
}

// The route turns StoryPatch.styleId into the style's copy.
export function updateStory(id: number, patch: Omit<StoryPatch, 'styleId'> & { writingStyle?: StyleFields | null }): boolean {
  const r = storyRow(id);
  if (!r) return false;
  transaction(() => {
    // The name, shelf and tags belong to the whole story, across its branches.
    db.prepare('UPDATE stories SET title = ?, favorite = ?, archived = ?, tags = ? WHERE root_id = ?').run(
      patch.title?.trim() || r.title,
      patch.favorite === undefined ? r.favorite : Number(patch.favorite),
      patch.archived === undefined ? r.archived : Number(patch.archived),
      patch.tags === undefined ? r.tags : JSON.stringify(patch.tags),
      r.root_id,
    );
    // Writing settings can differ from branch to branch.
    db.prepare('UPDATE stories SET style_json = ?, pov = ?, author_note = ?, branch_name = ? WHERE id = ?').run(
      patch.writingStyle === undefined ? r.style_json : patch.writingStyle ? JSON.stringify(patch.writingStyle) : '',
      patch.pov ?? r.pov,
      patch.authorNote === undefined ? r.author_note : patch.authorNote.trim(),
      patch.branchName?.trim() || r.branch_name,
      id,
    );
  });
  return true;
}

// Deletes one branch. If it was the family's root, the oldest remaining branch takes its place.
export function deleteStory(id: number): boolean {
  const r = storyRow(id);
  if (!r) return false;
  transaction(() => {
    db.prepare('DELETE FROM stories WHERE id = ?').run(id);
    if (r.root_id === id) {
      const heir = db.prepare('SELECT id FROM stories WHERE root_id = ? ORDER BY id LIMIT 1').get(id) as
        | { id: number }
        | undefined;
      if (heir) db.prepare('UPDATE stories SET root_id = ? WHERE root_id = ?').run(heir.id, id);
    }
  });
  if (getSetting('lastStoryId') === String(id)) setSetting('lastStoryId', '');
  return true;
}

// Deletes a story with all of its branches.
export function deleteFamily(id: number): boolean {
  const r = storyRow(id);
  if (!r) return false;
  const ids = (db.prepare('SELECT id FROM stories WHERE root_id = ?').all(r.root_id) as { id: number }[]).map((x) => x.id);
  db.prepare('DELETE FROM stories WHERE root_id = ?').run(r.root_id);
  if (ids.map(String).includes(getSetting('lastStoryId') ?? '')) setSetting('lastStoryId', '');
  return true;
}

// Copies a story. As a branch it joins the same family and stops at `uptoSeq`; otherwise it starts
// a family of its own.
export function copyStory(id: number, opts: { branch?: boolean; uptoSeq?: number; sourceBeatId?: number } = {}): number | null {
  const src = storyRow(id);
  if (!src) return null;
  const upto = opts.uptoSeq ?? Number.MAX_SAFE_INTEGER;
  return transaction(() => {
    const t = now();
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO stories (title, background, style_json, pov, protagonist_id, protagonist, opening, author_note,
           cover, tags, source_story_id, source_beat_id, created_at, active_at)
         SELECT ?, background, style_json, pov, protagonist_id, protagonist, opening, author_note,
           ?, tags, id, ?, ?, ?
         FROM stories WHERE id = ?`,
      )
      .run(opts.branch ? src.title : `${src.title}（副本）`, src.cover, opts.sourceBeatId ?? null, t, t, id);
    const newId = Number(lastInsertRowid);
    if (opts.branch) {
      db.prepare('UPDATE stories SET root_id = ?, branch_name = ?, favorite = ?, archived = ? WHERE id = ?').run(
        src.root_id,
        nextBranchName(src.root_id),
        src.favorite,
        src.archived,
        newId,
      );
    } else {
      db.prepare("UPDATE stories SET root_id = id, branch_name = '主线', cover = ? WHERE id = ?").run(pickCover(), newId);
    }
    db.prepare(
      `INSERT INTO story_characters (story_id, template_id, name, summary, card, example, at_start, sort)
       SELECT ?, template_id, name, summary, card, example, at_start, sort FROM story_characters WHERE story_id = ?`,
    ).run(newId, id);
    db.prepare(
      `INSERT INTO chapters (story_id, no, name, scene, first_seq)
       SELECT ?, no, name, scene, first_seq FROM chapters WHERE story_id = ? AND first_seq <= ?`,
    ).run(newId, id, Math.max(upto, 1));
    db.prepare(
      `INSERT INTO beats (story_id, seq, author, text, created_at)
       SELECT ?, seq, author, text, created_at FROM beats WHERE story_id = ? AND seq <= ?`,
    ).run(newId, id, upto);
    copyMemory(id, newId, upto);
    copyWorld(id, newId);
    return newId;
  });
}

export function clearBeats(id: number): void {
  transaction(() => {
    db.prepare('DELETE FROM beats WHERE story_id = ?').run(id);
    db.prepare('DELETE FROM summaries WHERE story_id = ?').run(id);
    db.prepare('DELETE FROM chapters WHERE story_id = ? AND no > 1').run(id);
    db.prepare('UPDATE stories SET read_beat_id = NULL, read_para = 0 WHERE id = ?').run(id);
  });
}

export function addBeat(storyId: number, author: Author, text: string): Beat {
  const { next } = db.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM beats WHERE story_id = ?').get(storyId) as {
    next: number;
  };
  const t = now();
  const { lastInsertRowid } = db
    .prepare('INSERT INTO beats (story_id, seq, author, text, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(storyId, next, author, text, t);
  db.prepare('UPDATE stories SET active_at = ? WHERE id = ?').run(t, storyId);
  return { id: Number(lastInsertRowid), seq: next, author, text, versions: 1, version: 0 };
}

export function getBeat(storyId: number, beatId: number): Beat | null {
  const b = db
    .prepare(
      `SELECT b.id, b.seq, b.author, b.text, b.version,
         (SELECT COUNT(*) FROM beat_versions v WHERE v.beat_id = b.id) AS n
       FROM beats b WHERE b.story_id = ? AND b.id = ?`,
    )
    .get(storyId, beatId) as BeatRow | undefined;
  return b ? toBeat(b) : null;
}

// Adds a new text for a beat and shows it. The first time, the original text becomes version 1.
export function addVersion(storyId: number, beatId: number, text: string): Beat | null {
  const beat = getBeat(storyId, beatId);
  if (!beat) return null;
  return transaction(() => {
    const insert = db.prepare('INSERT INTO beat_versions (beat_id, text, created_at) VALUES (?, ?, ?)');
    if (beat.versions === 1) {
      const { n } = db.prepare('SELECT COUNT(*) AS n FROM beat_versions WHERE beat_id = ?').get(beatId) as { n: number };
      if (n === 0) insert.run(beatId, beat.text, now());
    }
    insert.run(beatId, text, now());
    invalidateFrom(storyId, beat.seq);
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM beat_versions WHERE beat_id = ?').get(beatId) as { n: number };
    db.prepare('UPDATE beats SET text = ?, version = ? WHERE id = ?').run(text, n - 1, beatId);
    db.prepare('UPDATE stories SET active_at = ? WHERE id = ?').run(now(), storyId);
    return getBeat(storyId, beatId);
  });
}

export function showVersion(storyId: number, beatId: number, version: number): Beat | null {
  const row = db
    .prepare('SELECT text FROM beat_versions WHERE beat_id = ? ORDER BY id LIMIT 1 OFFSET ?')
    .get(beatId, version) as { text: string } | undefined;
  const beat = getBeat(storyId, beatId);
  if (!row || !beat) return null;
  db.prepare('UPDATE beats SET text = ?, version = ? WHERE id = ?').run(row.text, version, beatId);
  invalidateFrom(storyId, beat.seq);
  return getBeat(storyId, beatId);
}

// Removes every beat after `seq`, and chapters that started after it.
export function deleteAfter(storyId: number, seq: number): number {
  return transaction(() => {
    const { changes } = db.prepare('DELETE FROM beats WHERE story_id = ? AND seq > ?').run(storyId, seq);
    db.prepare('DELETE FROM chapters WHERE story_id = ? AND first_seq > ? AND no > 1').run(storyId, seq);
    invalidateFrom(storyId, seq + 1);
    db.prepare(
      `UPDATE stories SET read_beat_id = NULL, read_para = 0
       WHERE id = ? AND read_beat_id IS NOT NULL AND read_beat_id NOT IN (SELECT id FROM beats WHERE story_id = ?)`,
    ).run(storyId, storyId);
    return Number(changes);
  });
}

// A new, independent story holding everything up to and including `beatId`.
export function branchAt(storyId: number, beatId: number): { id: number; beatId: number } | null {
  const story = storyRow(storyId);
  const beat = getBeat(storyId, beatId);
  if (!story || !beat) return null;
  const id = copyStory(storyId, { branch: true, uptoSeq: beat.seq, sourceBeatId: beatId });
  if (!id) return null;
  const copy = db.prepare('SELECT id FROM beats WHERE story_id = ? AND seq = ?').get(id, beat.seq) as { id: number };
  setReadPosition(id, null, 0);
  return { id, beatId: copy.id };
}

// Remembers where the reader is, and that this is the story to reopen.
export function markOpened(id: number): void {
  db.prepare('UPDATE stories SET active_at = ? WHERE id = ?').run(now(), id);
  setSetting('lastStoryId', String(id));
}

export function setReadPosition(id: number, beatId: number | null, para: number): void {
  db.prepare('UPDATE stories SET read_beat_id = ?, read_para = ? WHERE id = ?').run(beatId, para, id);
}

export function getSetting(key: string): string | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setSetting(key: string, value: string): void {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    value,
  );
}

export function seedDemo(): void {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM stories').get() as { n: number };
  if (n > 0 || getSetting('seeded')) return;
  createStory({
    title: '雾港',
    background:
      '民国风格的虚构港口城市"雾港"。码头、货栈、茶楼与租界交错，情报在黑市里流通。你在寻找三年前失踪的哥哥，线索指向一个叫沈既白的情报商。',
    writingStyle: null,
    pov: 'second',
    protagonistId: null,
    protagonist: '二十六岁，报馆校对员，外表温和，心思缜密，不擅长说谎。',
    opening: '雨夜，旧港区码头。你按约定来见沈既白，但来晚了一刻钟。',
    characters: [
      {
        templateId: null,
        name: '沈既白',
        summary: '雾港码头的情报商',
        card: '三十二岁，男，雾港码头的情报商。话少，冷淡，说话常带半分嘲讽；记仇，也记恩。习惯在栏杆上按灭香烟。知道一些关于你哥哥的事，但不会轻易开口。',
        example: '',
        atStart: true,
      },
    ],
    chapter: { name: '雨夜码头', scene: '深夜 · 旧港区 · 你、沈既白' },
  });
  setSetting('seeded', '1');
}

export function addChapter(storyId: number, name: string, scene: string, firstSeq: number): void {
  const { no } = db.prepare('SELECT COALESCE(MAX(no), 0) + 1 AS no FROM chapters WHERE story_id = ?').get(storyId) as {
    no: number;
  };
  db.prepare('INSERT INTO chapters (story_id, no, name, scene, first_seq) VALUES (?, ?, ?, ?, ?)').run(
    storyId,
    no,
    name,
    scene,
    firstSeq,
  );
}

export function setChapterScene(chapterId: number, scene: string): void {
  db.prepare('UPDATE chapters SET scene = ? WHERE id = ?').run(scene, chapterId);
}
