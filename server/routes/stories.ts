import type { FastifyInstance, FastifyReply } from 'fastify';
import { kobold } from '../llm/model.ts';
import { historyStep, promptBudget, selfChecks, thinks, type Active } from '../llm/models.ts';
import { withGpu } from '../llm/gpu.ts';
import { STOP } from '../llm/qwen.ts';
import { CHINESE_TEXT } from '../llm/grammar.ts';
import { friendlyError } from '../llm/errors.ts';
import * as repo from '../story/repo.ts';
import { afterSentences, buildPrompt, tidy, trimIncomplete, worldScanText, type PromptOptions } from '../story/prompt.ts';
import * as world from '../world/repo.ts';
import { activate, lastUsed } from '../world/scan.ts';
import * as memory from '../memory/repo.ts';
import { memoryStatus, scheduleMemory } from '../memory/worker.ts';
import { createFromInput } from '../story/create.ts';
import { echoFilter } from '../story/echo.ts';
import { findProblems, usableRevision } from '../story/check.ts';
import { getStyle, snapshotStyle } from '../styles/repo.ts';
import type { Beat, GenEvent, ImpersonateEvent, NewStoryInput, Pov, StoryPatch, StoryState } from '../../shared/types.ts';

// Upper bound for one beat. The prompt asks for at most about 500 characters, which fits well within it.
const MAX_BEAT_TOKENS = 800;

// Styles written a line at a time (light novels, 修仙, 系统流) run on to the token limit whatever the
// prompt says. Past this many characters, a beat stops at the next line break.
const SOFT_BEAT_CHARS = 600;

// 接着写 adds one or two sentences; it stops after the second and is never longer than this.
const EXTEND_SENTENCES = 2;
const MAX_EXTEND_TOKENS = 200;

// Upper bound for a "替我写" suggestion; the prompt asks for at most 100 characters.
const MAX_IMPERSONATE_TOKENS = 200;

// The prompt for the next beat (or a rewrite, continuation or 替我写), with memory and world book.
function promptFor(storyId: number, opts: PromptOptions): string {
  const story = repo.getStory(storyId)!;
  const before = opts.beforeSeq ?? (opts.extend ? opts.extend.seq + 1 : undefined);
  const synopsis = memory.latestSynopsis(storyId, before);
  const settings = world.getSettings(storyId);
  const lore = activate(world.listEntries(storyId), settings, worldScanText(story, settings.scanDepth, opts));
  lastUsed.set(storyId, [...lore.constant, ...lore.triggered].map((e) => e.id));
  return buildPrompt(
    story,
    {
      state: memory.latestState(storyId, before)?.state ?? null,
      synopsis: synopsis.text,
      synopsisUpto: synopsis.upto,
      world: lore,
    },
    opts,
  );
}

// What the prompt takes from the model in use: its size limits and its 附加提示词.
const fitTo = (a: Active): PromptOptions => ({ budget: promptBudget(a), step: historyStep(a), extra: a.entry.extraPrompt });

// The story currently being written, so it can be stopped.
let running: { stopped: boolean; storyId: number; impersonating?: boolean } | null = null;
export const isWriting = () => running !== null;

type IdParams = { Params: { id: string } };

function notFound(reply: FastifyReply) {
  return reply.code(404).send({ error: '找不到这个故事' });
}

export async function storyRoutes(app: FastifyInstance) {
  app.get('/api/status', () => kobold.status());

  app.get('/api/app', () => {
    const last = Number(repo.getSetting('lastStoryId'));
    return { lastStoryId: last && repo.getStory(last) ? last : null };
  });

  app.get('/api/stories', () => repo.listStories());

  app.post<{ Body: Partial<NewStoryInput> }>('/api/stories', async (req, reply) => {
    const b = req.body ?? {};
    const title = b.title?.trim();
    if (!title) return reply.code(400).send({ error: '给故事起个名字' });
    const characterIds = (b.characterIds ?? []).map(Number).filter(Boolean).slice(0, 3);
    const pov: Pov = b.pov === 'first' || b.pov === 'third' ? b.pov : 'second';
    // A style is optional; without one the model writes in its own voice.
    const styleId = Number(b.styleId) || 0;
    if (styleId && !getStyle(styleId)) return reply.code(400).send({ error: '找不到这个文风' });
    const id = await createFromInput({
      title,
      background: b.background ?? '',
      protagonistId: Number(b.protagonistId) || null,
      protagonist: b.protagonist ?? '',
      characterIds,
      openingIds: Array.isArray(b.openingIds) ? b.openingIds.map(Number).filter(Boolean) : undefined,
      styleId,
      pov,
      opening: b.opening ?? '',
      world: Array.isArray(b.world) ? b.world.slice(0, 2000) : [],
      useGreeting: b.useGreeting !== false,
    });
    return { id };
  });

  app.get<IdParams>('/api/stories/:id', (req, reply) => {
    const id = Number(req.params.id);
    const story = repo.getStory(id);
    if (!story) return notFound(reply);
    repo.markOpened(id);
    return story;
  });

  app.patch<IdParams & { Body: StoryPatch }>('/api/stories/:id', (req, reply) => {
    const { styleId, ...patch } = req.body ?? {};
    // styleId 0 takes the story's style away.
    const writingStyle = styleId === undefined ? undefined : Number(styleId) ? snapshotStyle(Number(styleId)) : null;
    if (writingStyle === null && Number(styleId)) return reply.code(400).send({ error: '找不到这个文风' });
    if (!repo.updateStory(Number(req.params.id), { ...patch, writingStyle })) return notFound(reply);
    return { ok: true };
  });

  // ?family=1 deletes the story with all of its branches; otherwise just this branch.
  app.delete<IdParams & { Querystring: { family?: string } }>('/api/stories/:id', (req, reply) => {
    if (running) return reply.code(409).send({ error: '正在生成，请先停止' });
    const id = Number(req.params.id);
    const ok = req.query.family ? repo.deleteFamily(id) : repo.deleteStory(id);
    if (!ok) return notFound(reply);
    return { ok: true };
  });

  app.get<IdParams>('/api/stories/:id/branches', (req) => repo.listBranches(Number(req.params.id)));

  app.post<IdParams>('/api/stories/:id/copy', (req, reply) => {
    const id = repo.copyStory(Number(req.params.id));
    if (!id) return notFound(reply);
    return { id };
  });

  app.put<IdParams & { Body: { beatId: number | null; para?: number } }>('/api/stories/:id/position', (req) => {
    repo.setReadPosition(Number(req.params.id), req.body?.beatId ?? null, Math.max(0, Number(req.body?.para) || 0));
    return { ok: true };
  });

  app.post<IdParams>('/api/stories/:id/clear', (req, reply) => {
    if (running) return reply.code(409).send({ error: '正在生成，请先停止' });
    repo.clearBeats(Number(req.params.id));
    return { ok: true };
  });

  // Which story is being written right now, if any.
  // (A 替我写 in progress is not reported: nothing will be saved for the page to pick up.)
  app.get('/api/generation', () => ({ storyId: running && !running.impersonating ? running.storyId : null }));

  app.post('/api/generation/stop', async () => {
    if (running) {
      running.stopped = true;
      await kobold.abort();
    }
    return { ok: true };
  });

  // Streams one beat: the next one (optionally after the reader's input), a rewrite of `rewrite`,
  // or more of `extend`.
  async function stream(
    reply: FastifyReply,
    storyId: number,
    opts: { input?: string; rewrite?: Beat; extend?: Beat },
  ) {
    const job = { stopped: false, storyId };
    running = job;
    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    // The reader may leave mid-beat (on iPhone, switching apps drops the connection). Writing goes
    // on and the beat is saved; the page picks it up when it comes back.
    const send = (e: GenEvent) => {
      if (!reply.raw.destroyed && !reply.raw.writableEnded) reply.raw.write(`data: ${JSON.stringify(e)}\n\n`);
    };

    // Saves what was written. A rewrite replaces the beat (as a new version) and drops what followed it;
    // a continuation is saved as a new version of the beat with the new text appended.
    const save = (text: string, stopped: boolean, truncated: boolean): Beat | null => {
      const clean = tidy(text);
      if (!clean) {
        send({ type: 'done', beat: null, stopped });
        return null;
      }
      if (opts.extend) {
        const beat = repo.addVersion(storyId, opts.extend.id, tidy(opts.extend.text + text));
        send({ type: 'done', beat, stopped, truncated });
        return beat;
      }
      const target = opts.rewrite;
      if (!target) {
        const beat = repo.addBeat(storyId, 'ai', clean);
        send({ type: 'done', beat, stopped, truncated });
        return beat;
      }
      repo.deleteAfter(storyId, target.seq);
      const beat = repo.addVersion(storyId, target.id, clean);
      send({ type: 'done', beat, stopped, truncated, removedAfter: target.seq });
      return beat;
    };

    // 写完自检 (server/story/check.ts): the beat is read against the story so far; if it contradicts
    // it, a revision fixing just that becomes its new version. Continuations aren't checked.
    const check = async (beat: Beat) => {
      send({ type: 'checking' });
      const fixed = await withGpu(async () => {
        const story = repo.getStory(storyId);
        if (job.stopped || !story) return null;
        const problems = await findProblems(story, beat, memory.latestState(storyId, beat.seq)?.state ?? null);
        if (job.stopped || problems.length === 0) return { beat: null, problems };
        // Cut off by the length limit, a revision ends at its last full sentence, like a beat.
        const revised = tidy(
          trimIncomplete(await kobold.generate(
            (a) =>
              promptFor(storyId, {
                beforeSeq: beat.seq,
                revise: { draft: beat.text, problems },
                ...fitTo(a),
              }),
            { maxLength: MAX_BEAT_TOKENS, prose: true, think: false, grammar: CHINESE_TEXT, stop: STOP },
          )),
        );
        // The reader may have moved on (stopped, or changed the beat) in the meantime.
        const now = repo.getBeat(storyId, beat.id);
        if (job.stopped || !now || now.text !== beat.text || !usableRevision(beat.text, revised)) return { beat: null, problems };
        return { beat: repo.addVersion(storyId, beat.id, revised), problems };
      });
      send({ type: 'checked', beat: fixed?.beat ?? null, problems: fixed?.problems ?? [] });
    };

    let text = '';
    let truncated = false;
    // Whether the model in use checks each beat (set when the prompt is built).
    let checking = false;
    try {
      const input = opts.input?.trim();
      if (input) send({ type: 'user', beat: repo.addBeat(storyId, 'user', input) });

      await withGpu(async () => {
        if (job.stopped) return;
        const prompt = (a: Active) => {
          checking = !opts.extend && selfChecks(a);
          return promptFor(storyId, {
            beforeSeq: opts.rewrite?.seq,
            extend: opts.extend,
            think: thinks(a) && !opts.extend,
            ...fitTo(a),
          });
        };
        // The reader's input this beat answers, which the beat should not open by repeating.
        const before = opts.rewrite && repo.getStory(storyId)!.beats.filter((b) => b.seq < opts.rewrite!.seq).at(-1);
        const echo = echoFilter(opts.extend ? undefined : input || (before && before.author === 'user' ? before.text : undefined));
        const add = (piece: string) => {
          if (!piece) return;
          text += piece;
          send({ type: 'token', text: piece });
        };
        let cut = -1;
        const maxLength = opts.extend ? MAX_EXTEND_TOKENS : MAX_BEAT_TOKENS;
        const params = { maxLength, prose: true, grammar: CHINESE_TEXT, stop: STOP };
        for await (const chunk of kobold.stream(prompt, params)) {
          if (chunk.text) add(echo.push(chunk.text));
          if (chunk.finishReason === 'length') truncated = true;
          cut = opts.extend ? afterSentences(text, EXTEND_SENTENCES) : text.indexOf('\n', SOFT_BEAT_CHARS);
          if (cut > 0) break;
        }
        if (cut > 0) {
          text = text.slice(0, cut);
          await kobold.abort();
        } else add(echo.end());
      });
      // Like SillyTavern's "trim incomplete sentences": a beat cut off by the length limit ends at
      // its last full sentence.
      if (truncated) text = trimIncomplete(text);
      const saved = save(text, job.stopped, truncated && !job.stopped);
      // A failed check leaves the beat as written; it must not fall through to saving it again below.
      if (saved && checking && !job.stopped) await check(saved).catch(() => send({ type: 'checked', beat: null, problems: [] }));
    } catch (err) {
      // Keep whatever was written before the failure.
      if (tidy(text)) save(text, true, false);
      send({ type: 'error', message: friendlyError(err) });
    } finally {
      running = null;
      if (!reply.raw.destroyed) reply.raw.end();
      scheduleMemory(storyId);
    }
  }

  const busy = (reply: FastifyReply) => reply.code(409).send({ error: '正在生成，请先停止' });
  type BeatParams = { Params: { id: string; beatId: string } };

  app.post<IdParams & { Body: { input?: string } }>('/api/stories/:id/beats', async (req, reply) => {
    const storyId = Number(req.params.id);
    if (!repo.getStory(storyId)) return notFound(reply);
    if (running) return busy(reply);
    await stream(reply, storyId, { input: req.body?.input });
  });

  app.post<BeatParams>('/api/stories/:id/beats/:beatId/regenerate', async (req, reply) => {
    const storyId = Number(req.params.id);
    const beat = repo.getBeat(storyId, Number(req.params.beatId));
    if (!beat) return reply.code(404).send({ error: '找不到这一段' });
    if (beat.author !== 'ai') return reply.code(400).send({ error: '只能重新生成故事正文' });
    if (running) return busy(reply);
    await stream(reply, storyId, { rewrite: beat });
  });

  // 替我写: streams a suggested move for the protagonist. Nothing is saved; it lands in the reader's
  // input box to edit and send. Leaving the page drops it.
  app.post<IdParams & { Body: { hint?: string } }>('/api/stories/:id/impersonate', async (req, reply) => {
    const storyId = Number(req.params.id);
    const story = repo.getStory(storyId);
    if (!story) return notFound(reply);
    if (!story.beats.some((b) => b.author === 'ai')) return reply.code(400).send({ error: '先写出开场，再让 AI 替你写' });
    if (running) return busy(reply);
    const job = { stopped: false, storyId, impersonating: true };
    running = job;
    reply.hijack();
    reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
    const send = (e: ImpersonateEvent) => {
      if (!reply.raw.destroyed && !reply.raw.writableEnded) reply.raw.write(`data: ${JSON.stringify(e)}\n\n`);
    };
    reply.raw.on('close', () => {
      if (running === job && !reply.raw.writableEnded) {
        job.stopped = true;
        kobold.abort();
      }
    });
    let text = '';
    let truncated = false;
    try {
      await withGpu(async () => {
        if (job.stopped) return;
        const hint = String(req.body?.hint ?? '').slice(0, 500);
        const prompt = (a: Active) => promptFor(storyId, { impersonate: { hint }, ...fitTo(a) });
        const params = { maxLength: MAX_IMPERSONATE_TOKENS, prose: true, grammar: CHINESE_TEXT, stop: STOP };
        for await (const chunk of kobold.stream(prompt, params)) {
          if (chunk.text) {
            text += chunk.text;
            send({ type: 'token', text: chunk.text });
          }
          if (chunk.finishReason === 'length') truncated = true;
        }
      });
      if (truncated) text = trimIncomplete(text);
      send({ type: 'done', text: tidy(text) });
    } catch (err) {
      send({ type: 'error', message: friendlyError(err) });
    } finally {
      running = null;
      if (!reply.raw.destroyed) reply.raw.end();
    }
  });

  app.post<BeatParams>('/api/stories/:id/beats/:beatId/continue', async (req, reply) => {
    const storyId = Number(req.params.id);
    const story = repo.getStory(storyId);
    const beat = repo.getBeat(storyId, Number(req.params.beatId));
    if (!story || !beat) return reply.code(404).send({ error: '找不到这一段' });
    if (beat.author !== 'ai' || story.beats[story.beats.length - 1].id !== beat.id) {
      return reply.code(400).send({ error: '只能接着写最后一段' });
    }
    if (running) return busy(reply);
    await stream(reply, storyId, { extend: beat });
  });

  app.put<BeatParams & { Body: { text?: string } }>('/api/stories/:id/beats/:beatId', (req, reply) => {
    const text = req.body?.text?.trim();
    if (!text) return reply.code(400).send({ error: '内容不能为空' });
    if (running) return busy(reply);
    const beat = repo.addVersion(Number(req.params.id), Number(req.params.beatId), tidy(text));
    if (!beat) return reply.code(404).send({ error: '找不到这一段' });
    scheduleMemory(Number(req.params.id));
    return beat;
  });

  app.put<BeatParams & { Body: { version?: number } }>('/api/stories/:id/beats/:beatId/version', (req, reply) => {
    if (running) return busy(reply);
    const beat = repo.showVersion(Number(req.params.id), Number(req.params.beatId), Number(req.body?.version));
    if (!beat) return reply.code(404).send({ error: '找不到这个版本' });
    scheduleMemory(Number(req.params.id));
    return beat;
  });

  app.delete<BeatParams>('/api/stories/:id/beats/:beatId/after', (req, reply) => {
    const storyId = Number(req.params.id);
    const beat = repo.getBeat(storyId, Number(req.params.beatId));
    if (!beat) return reply.code(404).send({ error: '找不到这一段' });
    if (running) return busy(reply);
    const removed = repo.deleteAfter(storyId, beat.seq);
    scheduleMemory(storyId);
    return { removed };
  });

  app.post<IdParams & { Body: { beatId?: number } }>('/api/stories/:id/branch', (req, reply) => {
    if (running) return busy(reply);
    const result = repo.branchAt(Number(req.params.id), Number(req.body?.beatId));
    if (!result) return reply.code(404).send({ error: '找不到这一段' });
    scheduleMemory(result.id);
    return result;
  });

  // ---------- memory ----------

  app.get<IdParams>('/api/stories/:id/memory', (req, reply) => {
    const storyId = Number(req.params.id);
    const story = repo.getStory(storyId);
    if (!story) return notFound(reply);
    const { pending, failed } = memoryStatus(storyId);
    return { memory: memory.memoryOf(storyId, pending, failed), chapters: story.chapters };
  });

  app.post<IdParams>('/api/stories/:id/memory/retry', (req) => {
    scheduleMemory(Number(req.params.id));
    return { ok: true };
  });

  app.put<IdParams & { Body: { state?: StoryState } }>('/api/stories/:id/state', (req, reply) => {
    const storyId = Number(req.params.id);
    const latest = memory.latestState(storyId);
    const story = repo.getStory(storyId);
    if (!story || !req.body?.state) return notFound(reply);
    // Edits land on the beat that holds the current state, or the last story beat if none yet.
    const beatId = latest?.beatId ?? [...story.beats].reverse().find((b) => b.author === 'ai')?.id;
    if (!beatId) return reply.code(400).send({ error: '还没有正文，先写一段吧' });
    const s = req.body.state;
    const list = (v: unknown) => (Array.isArray(v) ? v.map(String).map((x) => x.trim()).filter(Boolean) : []);
    memory.saveState(beatId, {
      time: String(s.time ?? '').trim(),
      place: String(s.place ?? '').trim(),
      present: list(s.present),
      people: list(s.people),
      relations: list(s.relations),
      open: list(s.open),
      items: list(s.items),
      facts: list(s.facts),
      hidden: list(s.hidden),
    });
    return { ok: true };
  });

  app.put<IdParams & { Body: { text?: string } }>('/api/stories/:id/synopsis', (req) => {
    memory.setSynopsisText(Number(req.params.id), String(req.body?.text ?? '').trim());
    return { ok: true };
  });

  app.put<IdParams & { Params: { sid: string }; Body: { text?: string } }>('/api/stories/:id/summaries/:sid', (req, reply) => {
    const ok = memory.updateSummary(Number(req.params.id), Number(req.params.sid), String(req.body?.text ?? '').trim());
    return ok ? { ok } : reply.code(404).send({ error: '找不到这条回顾' });
  });

  app.delete<IdParams & { Params: { sid: string } }>('/api/stories/:id/summaries/:sid', (req, reply) => {
    const ok = memory.deleteSummary(Number(req.params.id), Number(req.params.sid));
    return ok ? { ok } : reply.code(404).send({ error: '找不到这条回顾' });
  });
}
