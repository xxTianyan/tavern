export type Author = 'user' | 'ai';

export interface Beat {
  id: number;
  author: Author;
  text: string;
}

export interface Chapter {
  no: number;
  name: string;
  scene: string;
}

export interface StoryView {
  title: string;
  chapter: Chapter;
  beats: Beat[];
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
