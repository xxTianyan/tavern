// Each entry upgrades the schema by one version. Never edit a shipped entry; append a new one.
export const migrations: string[] = [
  `
  CREATE TABLE stories (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    background TEXT NOT NULL DEFAULT '',
    style TEXT NOT NULL DEFAULT '',
    pov TEXT NOT NULL DEFAULT 'second',
    protagonist TEXT NOT NULL DEFAULT '',
    opening TEXT NOT NULL DEFAULT '',
    cover TEXT NOT NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    favorite INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    source_story_id INTEGER,
    source_beat_id INTEGER,
    read_beat_id INTEGER,
    created_at TEXT NOT NULL,
    active_at TEXT NOT NULL
  );

  CREATE TABLE story_characters (
    id INTEGER PRIMARY KEY,
    story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    template_id INTEGER,
    name TEXT NOT NULL,
    card TEXT NOT NULL DEFAULT '',
    sort INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE chapters (
    id INTEGER PRIMARY KEY,
    story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    no INTEGER NOT NULL,
    name TEXT NOT NULL,
    scene TEXT NOT NULL DEFAULT '',
    first_seq INTEGER NOT NULL
  );

  CREATE TABLE beats (
    id INTEGER PRIMARY KEY,
    story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    author TEXT NOT NULL CHECK (author IN ('user', 'ai')),
    text TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (story_id, seq)
  );

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  `
  ALTER TABLE stories ADD COLUMN read_para INTEGER NOT NULL DEFAULT 0;
  `,
  `
  CREATE TABLE characters (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('character', 'persona')),
    name TEXT NOT NULL,
    color TEXT NOT NULL,
    fields TEXT NOT NULL,
    brief TEXT NOT NULL DEFAULT '',
    adult INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'manual',
    card TEXT,
    has_avatar INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  `,
  `
  ALTER TABLE stories ADD COLUMN style_tags TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE stories ADD COLUMN protagonist_id INTEGER;
  ALTER TABLE story_characters ADD COLUMN summary TEXT NOT NULL DEFAULT '';
  `,
  `
  -- Earlier texts of a beat (from regenerating or editing). A beat with no rows here has one version.
  CREATE TABLE beat_versions (
    id INTEGER PRIMARY KEY,
    beat_id INTEGER NOT NULL REFERENCES beats(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX beat_versions_beat ON beat_versions(beat_id);
  ALTER TABLE beats ADD COLUMN version INTEGER NOT NULL DEFAULT 0;
  `,
  `
  -- The story state right after a beat. The current state is the one on the latest beat that has one.
  CREATE TABLE beat_states (
    beat_id INTEGER PRIMARY KEY REFERENCES beats(id) ON DELETE CASCADE,
    state TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE summaries (
    id INTEGER PRIMARY KEY,
    story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    from_seq INTEGER NOT NULL,
    to_seq INTEGER NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX summaries_story ON summaries(story_id, from_seq);
  ALTER TABLE stories ADD COLUMN synopsis TEXT NOT NULL DEFAULT '';
  `,
  `
  -- 'synopsis' rows are successive versions of the rolling 前情提要 (covering seq 1..to_seq);
  -- 'chapter' rows summarize one finished chapter.
  ALTER TABLE summaries ADD COLUMN kind TEXT NOT NULL DEFAULT 'chapter';
  ALTER TABLE stories ADD COLUMN author_note TEXT NOT NULL DEFAULT '';
  ALTER TABLE story_characters ADD COLUMN example TEXT NOT NULL DEFAULT '';
  `,
];
