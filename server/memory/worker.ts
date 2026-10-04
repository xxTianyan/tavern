// Keeps each story's memory current in the background: state after every beat, chapter breaks,
// chapter summaries and the rolling 前情提要. Runs at low GPU priority while the reader reads.
import { friendlyError } from '../llm/errors.ts';
import { estimateTokens } from '../llm/tokens.ts';
import { beatText, protagonistLine, protagonistName, selfName } from '../story/prompt.ts';
import * as stories from '../story/repo.ts';
import type { Beat, Chapter, StoryDetail } from '../../shared/types.ts';
import { extendSynopsis, extractState, personName, summarizeChapter } from './ai.ts';
import * as memory from './repo.ts';

// A chapter needs at least this many AI beats before it may end (longer chapters, as chosen).
const MIN_CHAPTER_BEATS = 8;
// Fold old text into the 前情提要 once this much is not covered by it…
const SYNOPSIS_TRIGGER = 9000;
// …taking about this much at a time, oldest first.
const SYNOPSIS_CHUNK = 4500;

const queued = new Set<number>();
const failures = new Map<number, string>();

export function scheduleMemory(storyId: number): void {
  failures.delete(storyId);
  if (queued.has(storyId)) return;
  queued.add(storyId);
  setTimeout(() => {
    work(storyId)
      .catch((err) => {
        failures.set(storyId, friendlyError(err));
        console.warn(`记忆整理失败（故事 ${storyId}）：${(err as Error).message}`);
      })
      .finally(() => queued.delete(storyId));
  }, 0);
}

// True when no story is being worked on; restoring a backup waits for this.
export function memoryIdle(): boolean {
  return queued.size === 0;
}

// Forgets past failures, e.g. after the data was replaced by a backup.
export function resetMemoryStatus(): void {
  failures.clear();
}

export function memoryStatus(storyId: number): { pending: boolean; failed: string | null } {
  return {
    pending: queued.has(storyId) || memory.unprocessedBeat(storyId) !== null,
    failed: failures.get(storyId) ?? null,
  };
}

// The newest text first, cut to roughly `budget` tokens.
function tail(beats: Beat[], budget: number): Beat[] {
  const out: Beat[] = [];
  let used = 0;
  for (let i = beats.length - 1; i >= 0; i--) {
    used += estimateTokens(beats[i].text);
    if (used > budget && out.length > 0) break;
    out.unshift(beats[i]);
  }
  return out;
}

const join = (story: StoryDetail, beats: Beat[]) => beats.map((b) => beatText(story, b)).filter(Boolean).join('\n\n');

function chapterAt(story: StoryDetail, seq: number): Chapter {
  return [...story.chapters].reverse().find((c) => c.firstSeq <= seq) ?? story.chapters[0];
}

async function updateState(storyId: number): Promise<boolean> {
  const target = memory.unprocessedBeat(storyId);
  if (!target) return false;
  const story = stories.getStory(storyId)!;
  const prev = memory.latestState(storyId);
  const fresh = story.beats.filter((b) => b.seq > (prev?.seq ?? 0) && b.seq <= target.seq);
  const chapter = chapterAt(story, target.seq);
  const chapterBeats = story.beats.filter((b) => b.author === 'ai' && b.seq >= chapter.firstSeq && b.seq <= target.seq).length;
  const self = selfName(story);
  const snapshot = story.beats.find((b) => b.id === target.id)?.text;

  const result = await extractState({
    self: protagonistLine(story),
    cast: story.characters.map((c) => c.name),
    chapterBeats,
    previous: prev?.state ?? null,
    text: join(story, tail(fresh, 3000)),
  });

  // 9B lists the protagonist among the others even when told the name.
  const own = protagonistName(story);
  if (own) result.state.people = result.state.people.filter((p) => personName(p) !== own);

  // The text may have changed while the model was busy; then this result is stale.
  const now = stories.getStory(storyId);
  const beat = now?.beats.find((b) => b.id === target.id);
  if (!now || !beat || beat.text !== snapshot) return true;
  memory.saveState(target.id, result.state);

  const scene = [result.state.time, result.state.place, [self, ...result.state.present].join('、')].filter(Boolean).join(' · ');
  const current = chapterAt(now, target.seq);
  if (!current.scene) stories.setChapterScene(current.id, scene);

  const isLast = now.beats[now.beats.length - 1].id === target.id;
  const isLatestChapter = now.chapters[now.chapters.length - 1].id === current.id;
  if (result.chapterEnd && result.nextChapter && chapterBeats >= MIN_CHAPTER_BEATS && isLast && isLatestChapter) {
    stories.addChapter(storyId, result.nextChapter, '', target.seq + 1);
  }
  return true;
}

async function summarizeChapters(storyId: number): Promise<boolean> {
  const story = stories.getStory(storyId)!;
  const done = new Set(memory.chapterSummaries(storyId).map((s) => s.fromSeq));
  for (let i = 0; i < story.chapters.length - 1; i++) {
    const c = story.chapters[i];
    if (done.has(c.firstSeq)) continue;
    const end = story.chapters[i + 1].firstSeq - 1;
    const beats = story.beats.filter((b) => b.seq >= c.firstSeq && b.seq <= end);
    if (beats.length === 0) continue;
    const text = await summarizeChapter(c.name, join(story, tail(beats, 8000)));
    memory.addChapterSummary(storyId, c.firstSeq, end, text);
    return true;
  }
  return false;
}

async function updateSynopsis(storyId: number): Promise<boolean> {
  const story = stories.getStory(storyId)!;
  const { text, upto } = memory.latestSynopsis(storyId);
  const open = story.beats.filter((b) => b.seq > upto);
  const total = open.reduce((n, b) => n + estimateTokens(b.text), 0);
  if (total < SYNOPSIS_TRIGGER) return false;
  const chunk: Beat[] = [];
  let used = 0;
  for (const b of open) {
    chunk.push(b);
    used += estimateTokens(b.text);
    if (used >= SYNOPSIS_CHUNK) break;
  }
  const next = await extendSynopsis(text, join(story, chunk));
  // Skip if the chunk was rewritten meanwhile.
  const lastSeq = chunk[chunk.length - 1].seq;
  const still = stories.getStory(storyId)?.beats.find((b) => b.seq === lastSeq);
  if (!still || still.text !== chunk[chunk.length - 1].text) return true;
  memory.addSynopsis(storyId, lastSeq, next);
  return true;
}

async function work(storyId: number): Promise<void> {
  for (let i = 0; i < 6; i++) {
    if (!stories.getStory(storyId)) return;
    if (await updateState(storyId)) continue;
    if (await summarizeChapters(storyId)) continue;
    if (await updateSynopsis(storyId)) continue;
    return;
  }
}
