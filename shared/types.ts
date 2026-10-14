export type Author = 'user' | 'ai';
export type Pov = 'first' | 'second' | 'third';

export interface Beat {
  id: number;
  seq: number;
  author: Author;
  text: string;
  // How many versions this beat has, and which one is shown (0-based).
  versions: number;
  version: number;
}

export interface Chapter {
  id: number;
  no: number;
  name: string;
  scene: string;
  firstSeq: number;
}

// A character as it exists inside one story: a snapshot taken from the library.
export interface StoryCharacter {
  templateId: number | null;
  name: string;
  summary: string;
  card: string;
  // Example dialogue from the card, used to catch the character's voice.
  example: string;
  // On stage when the story opens. The others enter later, when the plot needs them.
  atStart: boolean;
}

// One book on the library shelf: a story with all its branches.
export interface StorySummary {
  // The family's root story.
  id: number;
  // The branch to open: the one read most recently.
  openId: number;
  branchCount: number;
  title: string;
  cover: string;
  tags: string[];
  favorite: boolean;
  archived: boolean;
  chapter: string;
  lastLine: string;
  activeAt: string;
}

export interface StoryDetail {
  id: number;
  rootId: number;
  branchName: string;
  branchCount: number;
  title: string;
  background: string;
  // The style chosen for this branch, copied from the library. Null for stories from before styles.
  writingStyle: StyleFields | null;
  pov: Pov;
  protagonistId: number | null;
  protagonist: string;
  opening: string;
  authorNote: string;
  tags: string[];
  characters: StoryCharacter[];
  chapters: Chapter[];
  beats: Beat[];
  readBeatId: number | null;
  readPara: number;
}

// What the new-story flow sends. Characters and the protagonist come from the library.
export interface NewStoryInput {
  title: string;
  background: string;
  protagonistId: number | null;
  protagonist: string;
  characterIds: number[];
  // Which of characterIds are there when the story opens; may be none. Missing: all of them.
  openingIds?: number[];
  // 0: no style.
  styleId: number;
  pov: Pov;
  opening: string;
  // A world book imported while creating the story.
  world?: WorldEntryInput[];
  // With one character and no opening given: open with the card's greeting (SillyTavern's first
  // message) instead of having the AI write one. Defaults to true.
  useGreeting?: boolean;
}

export interface StoryPatch {
  title?: string;
  favorite?: boolean;
  archived?: boolean;
  tags?: string[];
  // Copies this style from the library into the branch; 0 takes the branch's style away.
  styleId?: number;
  pov?: Pov;
  authorNote?: string;
  branchName?: string;
}

export interface BranchInfo {
  id: number;
  name: string;
  // Where it split off, as a beat position in its source (null for the main line).
  fromSeq: number | null;
  chapter: string;
  beats: number;
  activeAt: string;
}

// The cloud APIs a model entry can be.
export type CloudKind = 'deepseek' | 'gemini';

// A model service the reader registered in 设置: KoboldCpp at an address, or a cloud API.
export interface ModelEntry {
  id: string;
  name: string;
  // KoboldCpp's address. For a cloud API, its address (normally https://api.deepseek.com, or
  // https://generativelanguage.googleapis.com/v1beta for Gemini).
  url: string;
  // Missing for KoboldCpp.
  kind?: CloudKind;
  // Cloud only: the API key.
  apiKey?: string;
  // Whether story prose thinks first (先思考再写). Missing: yes for cloud models, no for local ones.
  thinking?: boolean;
  // 写完自检: each new beat is checked against the story so far and revised if it contradicts it.
  // Missing: yes for cloud models, no for local ones.
  selfCheck?: boolean;
  // 附加提示词: the reader's own instructions for this model (say, rules taken from a SillyTavern preset),
  // added after the writing rules for prose, 替我写 and revisions.
  extraPrompt?: string;
  // No longer used: entries saved when Pro could be picked. Always deepseek-flash now.
  cloudModel?: string;
  // The reader's prose samplers (shared/samplers.ts), and, not shown in the app, the prompt budget in tokens.
  samplers?: Record<string, number | string[]>;
  promptBudget?: number;
}

// What the app sees: the key itself never leaves the server.
export interface ModelInfo extends Omit<ModelEntry, 'apiKey'> {
  hasKey?: boolean;
  // The one every story uses.
  preferred: boolean;
  online: boolean;
  // What KoboldCpp reports when it is running; for a cloud API, the model name.
  model?: string;
  maxContext?: number;
  // Cloud: account balance (DeepSeek only), and why it can't be used right now.
  balance?: string;
  error?: string;
  // The prose samplers without the reader's settings, for 设置's "恢复默认".
  proseDefaults: Record<string, number>;
}

// The model in use right now.
export interface ModelStatus {
  ok: boolean;
  // The reader's name for it, and the model file KoboldCpp reports.
  name?: string;
  model?: string;
  maxContext?: number;
  error?: string;
}

// Events sent from the server while a beat is being written.
export type GenEvent =
  | { type: 'user'; beat: Beat }
  | { type: 'token'; text: string }
  | { type: 'done'; beat: Beat | null; stopped: boolean; removedAfter?: number; truncated?: boolean }
  // 写完自检: checking the beat just saved, and what came of it (a revision is a new version).
  | { type: 'checking' }
  | { type: 'checked'; beat: Beat | null; problems: string[] }
  | { type: 'error'; message: string };

// Events while writing a 替我写 suggestion.
export type ImpersonateEvent =
  | { type: 'token'; text: string }
  | { type: 'done'; text: string }
  | { type: 'error'; message: string };

// ---------- characters ----------

export type CharacterKind = 'character' | 'persona';

export interface CharacterFields {
  name: string;
  age: string;
  summary: string;
  appearance: string;
  personality: string;
  speech: string;
  background: string;
  scenario: string;
  firstMessage: string;
  example: string;
  notes: string;
}

export interface Character extends CharacterFields {
  id: number;
  kind: CharacterKind;
  color: string;
  avatarUrl: string | null;
  brief: string;
  source: 'manual' | 'import' | 'generated';
  updatedAt: string;
}

export interface CharacterInput extends CharacterFields {
  kind: CharacterKind;
  brief?: string;
  source?: Character['source'];
  // New avatar as base64 PNG; null removes it; undefined keeps the current one.
  avatar?: string | null;
  // Original SillyTavern card, kept so fields we don't edit survive export.
  card?: unknown;
}

export interface CharacterCandidate {
  name: string;
  gender: string;
  age: number;
  summary: string;
  appearance: string;
  personality: string;
  speech: string;
  background: string;
}

// ---------- memory ----------

// What the story knows at a point in time. Kept per beat, so it rolls back with the text.
export interface StoryState {
  time: string;
  place: string;
  present: string[];
  // 人物档案: every named character but the protagonist, "名字：身份…", so made-up people keep who they are.
  people: string[];
  relations: string[];
  open: string[];
  items: string[];
  facts: string[];
  hidden: string[];
}

// A condensed stretch of earlier text.
export interface Summary {
  id: number;
  fromSeq: number;
  toSeq: number;
  text: string;
  // The chapter it covers, for chapter summaries.
  chapter?: string;
}

export interface StoryMemory {
  state: StoryState | null;
  // True while the latest text has not been folded into the state yet.
  pending: boolean;
  failed: string | null;
  // The rolling 前情提要 and how far it reaches.
  synopsis: string;
  synopsisUpto: number;
  // Summaries of finished chapters.
  summaries: Summary[];
}

// ---------- export, import and backup ----------

// A story saved to a file: one story with its branches (or a single branch on its own).
export interface StoryFile {
  format: 'yimeng-story';
  version: 1;
  exportedAt: string;
  title: string;
  cover: string;
  tags: string[];
  // The first branch is the main line; the others split off an earlier branch in this list.
  branches: StoryFileBranch[];
}

export interface StoryFileBranch {
  name: string;
  // Index of the branch this one split off, and the beat it split after.
  from: { branch: number; seq: number } | null;
  background: string;
  // Missing or null in files from before styles.
  writingStyle?: StyleFields | null;
  pov: Pov;
  protagonist: string;
  opening: string;
  authorNote: string;
  characters: Omit<StoryCharacter, 'templateId'>[];
  chapters: { no: number; name: string; scene: string; firstSeq: number }[];
  beats: {
    seq: number;
    author: Author;
    text: string;
    // Every version when there is more than one, and which one is shown.
    versions: string[];
    version: number;
    state: StoryState | null;
    createdAt: string;
  }[];
  summaries: { kind: 'synopsis' | 'chapter'; fromSeq: number; toSeq: number; text: string }[];
  read: { seq: number; para: number } | null;
  // Missing in files from before the world book.
  world?: { entries: WorldEntryInput[]; settings: WorldSettings };
}

export interface BackupInfo {
  name: string;
  kind: 'auto' | 'before-restore';
  at: string;
  size: number;
}

// ---------- world book ----------

// How secondary keywords combine with the primary ones (SillyTavern's selectiveLogic).
export type WorldLogic = 'and_any' | 'and_all' | 'not_any' | 'not_all';

export interface WorldEntryInput {
  title: string;
  // Any one of these in the recent text activates the entry. "/…/flags" is a regular expression.
  keys: string[];
  secondaryKeys: string[];
  logic: WorldLogic;
  content: string;
  // Always included, keywords or not.
  constant: boolean;
  enabled: boolean;
  caseSensitive: boolean;
  // Higher goes later in the prompt and wins when the budget is tight.
  order: number;
  // Where it came from: '' when written here, else the imported book's or character's name.
  source: string;
  // SillyTavern fields we keep for export only.
  extra?: Record<string, unknown>;
}

export interface WorldEntry extends WorldEntryInput {
  id: number;
}

export interface WorldSettings {
  // How many recent beats are searched for keywords.
  scanDepth: number;
  // Token budget for all entries together.
  budget: number;
  // Activated entries' text can activate further entries.
  recursive: boolean;
}

export interface WorldBook {
  entries: WorldEntry[];
  settings: WorldSettings;
  // Entries used for the most recent beat (since the server started).
  lastUsed: number[];
  translating: { done: number; total: number; failed: number } | null;
}

// ---------- styles ----------

// A writing style: what the prose should sound like. Kept in the style library and copied into
// each story that uses it.
export interface StyleFields {
  name: string;
  // One sentence on what the world is like, e.g. whether anything supernatural exists.
  tone: string;
  // A passage the model imitates: sentence length, rhythm, wording, dialogue.
  sample: string;
  // Concrete writing rules, one per line.
  rules: string;
  // The point of view a new story switches to when it picks this style.
  pov: Pov;
}

export interface Style extends StyleFields {
  id: number;
  builtin: boolean;
  updatedAt: string;
}

// What "让 AI 写" returns: a draft to review before saving.
export interface StyleDraft {
  tone: string;
  rules: string;
  sample: string;
}
