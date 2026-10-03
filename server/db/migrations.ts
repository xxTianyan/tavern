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
  `
  -- Branches of one story form a family under its root; each has a name of its own.
  ALTER TABLE stories ADD COLUMN root_id INTEGER;
  ALTER TABLE stories ADD COLUMN branch_name TEXT NOT NULL DEFAULT '';
  WITH RECURSIVE chain(id, root) AS (
    SELECT id, id FROM stories
    WHERE source_story_id IS NULL OR source_story_id NOT IN (SELECT id FROM stories)
    UNION ALL
    SELECT s.id, c.root FROM stories s JOIN chain c ON s.source_story_id = c.id
  )
  UPDATE stories SET root_id = (SELECT root FROM chain WHERE chain.id = stories.id);
  UPDATE stories SET root_id = id WHERE root_id IS NULL;
  UPDATE stories SET branch_name = CASE
    WHEN id = root_id THEN '主线'
    ELSE '分支' || substr('一二三四五六七八九十', (
      SELECT COUNT(*) FROM stories s2 WHERE s2.root_id = stories.root_id AND s2.id <> s2.root_id AND s2.id <= stories.id
    ), 1)
  END;
  `,
  `
  -- World info (SillyTavern's lorebook), one copy per story branch. Fields SillyTavern has but we
  -- don't use stay in "extra" so they survive export.
  CREATE TABLE world_entries (
    id INTEGER PRIMARY KEY,
    story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '',
    keys TEXT NOT NULL DEFAULT '[]',
    secondary_keys TEXT NOT NULL DEFAULT '[]',
    logic TEXT NOT NULL DEFAULT 'and_any',
    content TEXT NOT NULL DEFAULT '',
    constant INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    case_sensitive INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 100,
    source TEXT NOT NULL DEFAULT '',
    extra TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  );
  CREATE INDEX world_entries_story ON world_entries(story_id);
  ALTER TABLE stories ADD COLUMN world_settings TEXT NOT NULL DEFAULT '{}';
  `,
  `
  -- Whether a character is on stage when the story opens; the rest enter as the plot needs them.
  -- Existing stories keep every character on stage.
  ALTER TABLE story_characters ADD COLUMN at_start INTEGER NOT NULL DEFAULT 1;
  `,
  `
  -- The style library. builtin_key marks the shipped styles (it stays after the reader edits one).
  CREATE TABLE styles (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    tone TEXT NOT NULL DEFAULT '',
    sample TEXT NOT NULL DEFAULT '',
    rules TEXT NOT NULL DEFAULT '',
    pov TEXT NOT NULL DEFAULT 'first',
    builtin_key TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  -- Each branch keeps its own copy of the chosen style (JSON StyleFields, '' for none). The old
  -- style and style_tags columns are no longer used.
  ALTER TABLE stories ADD COLUMN style_json TEXT NOT NULL DEFAULT '';
  `,
];
