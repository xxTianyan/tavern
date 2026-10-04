// Story state, the rolling 前情提要 and chapter summaries. All of it is tied to beat positions,
// so it rolls back when beats are rewritten, deleted or branched.
import { db } from '../db/index.ts';
import { chineseNumber } from '../../shared/numerals.ts';
import type { StoryMemory, StoryState, Summary } from '../../shared/types.ts';

const now = () => new Date().toISOString();

export function emptyState(): StoryState {
  return { time: '', place: '', present: [], people: [], relations: [], open: [], items: [], facts: [], hidden: [] };
}

// The state on the latest beat (before `beforeSeq`) that has one.
export function latestState(
  storyId: number,
  beforeSeq = Number.MAX_SAFE_INTEGER,
): { seq: number; beatId: number; state: StoryState } | null {
  const row = db
    .prepare(
      `SELECT b.seq, b.id, s.state FROM beat_states s JOIN beats b ON b.id = s.beat_id
       WHERE b.story_id = ? AND b.seq < ? ORDER BY b.seq DESC LIMIT 1`,
    )
    .get(storyId, beforeSeq) as { seq: number; id: number; state: string } | undefined;
  return row ? { seq: row.seq, beatId: row.id, state: { ...emptyState(), ...JSON.parse(row.state) } } : null;
}

export function saveState(beatId: number, state: StoryState): void {
  db.prepare(
    `INSERT INTO beat_states (beat_id, state, created_at) VALUES (?, ?, ?)
     ON CONFLICT(beat_id) DO UPDATE SET state = excluded.state`,
  ).run(beatId, JSON.stringify(state), now());
}

// The newest AI beat that has not been folded into the state yet.
export function unprocessedBeat(storyId: number): { id: number; seq: number } | null {
  const row = db
    .prepare(
      `SELECT b.id, b.seq FROM beats b LEFT JOIN beat_states s ON s.beat_id = b.id
       WHERE b.story_id = ? AND b.author = 'ai' AND s.beat_id IS NULL
         AND b.seq > COALESCE((SELECT MAX(b2.seq) FROM beats b2 JOIN beat_states s2 ON s2.beat_id = b2.id
                               WHERE b2.story_id = ?), 0)
       ORDER BY b.seq DESC LIMIT 1`,
    )
    .get(storyId, storyId) as { id: number; seq: number } | undefined;
  return row ?? null;
}

export function latestSynopsis(storyId: number, beforeSeq = Number.MAX_SAFE_INTEGER): { text: string; upto: number } {
  const row = db
    .prepare(
      "SELECT text, to_seq FROM summaries WHERE story_id = ? AND kind = 'synopsis' AND to_seq < ? ORDER BY to_seq DESC LIMIT 1",
    )
    .get(storyId, beforeSeq) as { text: string; to_seq: number } | undefined;
  return row ? { text: row.text, upto: row.to_seq } : { text: '', upto: 0 };
}

export function addSynopsis(storyId: number, upto: number, text: string): void {
  db.prepare("INSERT INTO summaries (story_id, kind, from_seq, to_seq, text, created_at) VALUES (?, 'synopsis', 1, ?, ?, ?)").run(
    storyId,
    upto,
    text,
    now(),
  );
}

export function setSynopsisText(storyId: number, text: string): void {
  const { upto } = latestSynopsis(storyId);
  if (upto === 0) addSynopsis(storyId, 0, text);
  else
    db.prepare("UPDATE summaries SET text = ? WHERE story_id = ? AND kind = 'synopsis' AND to_seq = ?").run(
      text,
      storyId,
      upto,
    );
}

export function chapterSummaries(storyId: number): Summary[] {
  const rows = db
    .prepare(
      `SELECT s.id, s.from_seq, s.to_seq, s.text, c.no, c.name FROM summaries s
       LEFT JOIN chapters c ON c.story_id = s.story_id AND c.first_seq = s.from_seq
       WHERE s.story_id = ? AND s.kind = 'chapter' ORDER BY s.from_seq`,
    )
    .all(storyId) as unknown as { id: number; from_seq: number; to_seq: number; text: string; no: number; name: string }[];
  return rows.map((r) => ({
    id: r.id,
    fromSeq: r.from_seq,
    toSeq: r.to_seq,
    text: r.text,
    chapter: r.name ? `第${chineseNumber(r.no)}章 · ${r.name}` : undefined,
  }));
}

export function addChapterSummary(storyId: number, fromSeq: number, toSeq: number, text: string): void {
  db.prepare("INSERT INTO summaries (story_id, kind, from_seq, to_seq, text, created_at) VALUES (?, 'chapter', ?, ?, ?, ?)").run(
    storyId,
    fromSeq,
    toSeq,
    text,
    now(),
  );
}

export function updateSummary(storyId: number, id: number, text: string): boolean {
  return db.prepare('UPDATE summaries SET text = ? WHERE story_id = ? AND id = ?').run(text, storyId, id).changes > 0;
}

export function deleteSummary(storyId: number, id: number): boolean {
  return db.prepare('DELETE FROM summaries WHERE story_id = ? AND id = ?').run(storyId, id).changes > 0;
}

// Text from `seq` on changed: everything derived from it is stale.
export function invalidateFrom(storyId: number, seq: number): void {
  db.prepare('DELETE FROM beat_states WHERE beat_id IN (SELECT id FROM beats WHERE story_id = ? AND seq >= ?)').run(
    storyId,
    seq,
  );
  db.prepare('DELETE FROM summaries WHERE story_id = ? AND to_seq >= ?').run(storyId, seq);
}

// Copies memory up to `uptoSeq` into a branched story (beats are matched by position).
export function copyMemory(fromStory: number, toStory: number, uptoSeq: number): void {
  db.prepare(
    `INSERT INTO beat_states (beat_id, state, created_at)
     SELECT nb.id, s.state, s.created_at FROM beat_states s
     JOIN beats ob ON ob.id = s.beat_id
     JOIN beats nb ON nb.story_id = ? AND nb.seq = ob.seq
     WHERE ob.story_id = ? AND ob.seq <= ?`,
  ).run(toStory, fromStory, uptoSeq);
  db.prepare(
    `INSERT INTO summaries (story_id, kind, from_seq, to_seq, text, created_at)
     SELECT ?, kind, from_seq, to_seq, text, created_at FROM summaries WHERE story_id = ? AND to_seq <= ?`,
  ).run(toStory, fromStory, uptoSeq);
}

export function memoryOf(storyId: number, pending: boolean, failed: string | null): StoryMemory {
  const synopsis = latestSynopsis(storyId);
  return {
    state: latestState(storyId)?.state ?? null,
    pending,
    failed,
    synopsis: synopsis.text,
    synopsisUpto: synopsis.upto,
    summaries: chapterSummaries(storyId),
  };
}
