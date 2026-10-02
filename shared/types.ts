export type Author = 'user' | 'ai';
export type Pov = 'first' | 'second' | 'third';

export interface Beat {
  id: number;
  seq: number;
  author: Author;
  text: string;
}

export interface Chapter {
  id: number;
  no: number;
  name: string;
  scene: string;
  firstSeq: number;
}

export interface StoryCharacter {
  name: string;
  card: string;
}

// One book on the library shelf.
export interface StorySummary {
  id: number;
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
  title: string;
  background: string;
  style: string;
  pov: Pov;
  protagonist: string;
  opening: string;
  tags: string[];
  characters: StoryCharacter[];
  chapters: Chapter[];
  beats: Beat[];
  readBeatId: number | null;
  readPara: number;
}

export interface NewStoryInput {
  title: string;
  background: string;
  style: string;
  pov: Pov;
  protagonist: string;
  opening: string;
  characters: StoryCharacter[];
}

export interface StoryPatch {
  title?: string;
  favorite?: boolean;
  archived?: boolean;
  tags?: string[];
}

export interface ModelStatus {
  ok: boolean;
  model?: string;
  maxContext?: number;
  error?: string;
}

// Events sent from the server while a beat is being written.
export type GenEvent =
  | { type: 'user'; beat: Beat }
  | { type: 'token'; text: string }
  | { type: 'done'; beat: Beat | null; stopped: boolean }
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
  adult: boolean;
  source: 'manual' | 'import' | 'generated';
  updatedAt: string;
}

export interface CharacterInput extends CharacterFields {
  kind: CharacterKind;
  adult: boolean;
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
