import type { Pov, WorldEntryInput } from '../../../shared/types.ts';

// The new-story form, kept in session storage so leaving to create a character doesn't lose it.
export interface StoryDraft {
  step: number;
  title: string;
  background: string;
  protagonistId: number | null;
  protagonist: string;
  characterIds: number[];
  // Characters on stage when the story opens; null until the reader picks (then: the first one).
  openingIds: number[] | null;
  styleTags: string[];
  style: string;
  pov: Pov;
  opening: string;
  // A world book picked in step 1.
  world: { name: string; entries: WorldEntryInput[] } | null;
  // With one character and no opening: start from the card's greeting.
  useGreeting: boolean;
}

const KEY = 'yimeng.storyDraft';

function blank(): StoryDraft {
  return {
    step: 1,
    title: '',
    background: '',
    protagonistId: null,
    protagonist: '',
    characterIds: [],
    openingIds: null,
    styleTags: [],
    style: '',
    pov: 'second',
    opening: '',
    world: null,
    useGreeting: true,
  };
}

function load(): StoryDraft {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) return { ...blank(), ...JSON.parse(raw) };
  } catch {
    // Storage unavailable: start fresh.
  }
  return blank();
}

export const storyDraft = $state<{ value: StoryDraft }>({ value: load() });

export function saveStoryDraft(): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(storyDraft.value));
  } catch {
    // Not critical.
  }
}

export function resetStoryDraft(): void {
  storyDraft.value = blank();
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Not critical.
  }
}

// Set right after a story is created, so its page writes the opening on arrival.
export const autostart = { storyId: 0 };

// Set when a beat action was saved as a new story: the new story's page carries it out on arrival.
export const pendingAction = { storyId: 0, beatId: 0, action: '' as '' | 'regenerate' | 'edit' };
