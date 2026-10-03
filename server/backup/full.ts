// Whole-library backups: the database plus character pictures, in one zip. `config.json` stays out,
// since it describes this machine (the model address), not the user's data.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dataDir } from '../config.ts';
import { db, migrate } from '../db/index.ts';
import { zip, unzip, type ZipEntry } from './zip.ts';
import { seedBuiltinStyles } from '../styles/repo.ts';
import type { BackupInfo } from '../../shared/types.ts';

const backupDir = dataDir + 'backups/';
const avatarDir = dataDir + 'avatars/';
// Automatic backups: one a day, the last week kept. Plus the last few taken right before a restore.
const KEEP: Record<BackupInfo['kind'], number> = { auto: 7, 'before-restore': 5 };
const DAY = 24 * 60 * 60 * 1000;

const stamp = (d = new Date()) => d.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');

// A consistent copy of the live database, even while it is being written.
function snapshotDb(): Buffer {
  const tmp = dataDir + `snapshot-${process.pid}.db`;
  rmSync(tmp, { force: true });
  db.prepare('VACUUM INTO ?').run(tmp);
  try {
    return readFileSync(tmp);
  } finally {
    rmSync(tmp, { force: true });
  }
}

export function makeBackup(): Buffer {
  const entries: ZipEntry[] = [{ name: 'tavern.db', data: snapshotDb() }];
  if (existsSync(avatarDir)) {
    for (const f of readdirSync(avatarDir)) {
      if (/^\d+\.png$/.test(f)) entries.push({ name: `avatars/${f}`, data: readFileSync(avatarDir + f) });
    }
  }
  return zip(entries);
}

export function backupFilename(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `一梦备份-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.zip`;
}

function saveBackup(kind: BackupInfo['kind']): void {
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(backupDir + `${kind}-${stamp()}.zip`, makeBackup());
  for (const old of listBackups().filter((b) => b.kind === kind).slice(KEEP[kind])) rmSync(backupDir + old.name);
}

export function listBackups(): BackupInfo[] {
  if (!existsSync(backupDir)) return [];
  return readdirSync(backupDir)
    .map((name) => {
      const m = name.match(/^(auto|before-restore)-(\d{8})-(\d{6})\.zip$/);
      if (!m) return null;
      const [, kind, d, t] = m;
      const at = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4)}Z`;
      return { name, kind: kind as BackupInfo['kind'], at, size: statSync(backupDir + name).size };
    })
    .filter((b): b is BackupInfo => b !== null)
    .sort((a, b) => b.at.localeCompare(a.at));
}

export function readBackup(name: string): Buffer | null {
  if (!listBackups().some((b) => b.name === name)) return null;
  return readFileSync(backupDir + name);
}

// Makes today's automatic backup if there is none yet, and drops the oldest beyond a week.
export function autoBackup(): void {
  try {
    const autos = listBackups().filter((b) => b.kind === 'auto');
    if (autos.length > 0 && Date.now() - new Date(autos[0].at).getTime() < DAY - 60 * 60 * 1000) return;
    saveBackup('auto');
  } catch (err) {
    console.warn(`自动备份失败：${(err as Error).message}`);
  }
}

export function startAutoBackup(): void {
  autoBackup();
  setInterval(autoBackup, 60 * 60 * 1000).unref();
}

// Replaces everything with the contents of a backup. The current data is saved first, so a
// mistaken restore can itself be undone.
export function restoreBackup(archive: Buffer): void {
  const entries = unzip(archive).filter((e) => !e.name.startsWith('__MACOSX/'));
  const dbEntry = entries.find((e) => e.name === 'tavern.db' || e.name.endsWith('/tavern.db'));
  if (!dbEntry) throw new Error('备份里没有找到故事数据');
  const avatars = entries
    .map((e) => ({ file: e.name.match(/(?:^|\/)avatars\/(\d+\.png)$/)?.[1], data: e.data }))
    .filter((a): a is { file: string; data: Buffer } => !!a.file);

  // Check and upgrade the backup on its own before touching the live data.
  const tmp = dataDir + `restore-${process.pid}.db`;
  rmSync(tmp, { force: true });
  writeFileSync(tmp, dbEntry.data);
  try {
    const incoming = new DatabaseSync(tmp);
    try {
      const ok = incoming.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'stories'").get();
      if (!ok) throw new Error('这不是一梦的备份文件');
      if ((incoming.prepare('PRAGMA quick_check').get() as { quick_check: string }).quick_check !== 'ok') {
        throw new Error('备份文件已损坏');
      }
      migrate(incoming);
    } finally {
      incoming.close();
    }

    saveBackup('before-restore');

    const tables = (
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]
    ).map((t) => t.name);
    db.prepare('ATTACH DATABASE ? AS incoming').run(tmp);
    db.exec('PRAGMA foreign_keys = OFF');
    try {
      db.exec('BEGIN');
      try {
        for (const t of tables) {
          const cols = (db.prepare(`PRAGMA main.table_info("${t}")`).all() as { name: string }[])
            .map((c) => `"${c.name}"`)
            .join(', ');
          db.exec(`DELETE FROM main."${t}"`);
          db.exec(`INSERT INTO main."${t}" (${cols}) SELECT ${cols} FROM incoming."${t}"`);
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    } finally {
      db.exec('PRAGMA foreign_keys = ON');
      db.exec('DETACH DATABASE incoming');
    }
  } finally {
    rmSync(tmp, { force: true });
  }
  // A backup from before the style library comes back without the shipped styles.
  seedBuiltinStyles();

  // Swap in the pictures after the data is in place.
  const fresh = dataDir + 'avatars-restoring/';
  rmSync(fresh, { recursive: true, force: true });
  mkdirSync(fresh);
  for (const a of avatars) writeFileSync(fresh + a.file, a.data);
  const old = dataDir + 'avatars-old/';
  rmSync(old, { recursive: true, force: true });
  if (existsSync(avatarDir)) renameSync(avatarDir, old);
  renameSync(fresh, avatarDir);
  rmSync(old, { recursive: true, force: true });
}
