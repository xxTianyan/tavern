import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dataDir } from '../config.ts';
import { migrations } from './migrations.ts';

mkdirSync(dataDir, { recursive: true });

export const db = new DatabaseSync(dataDir + 'tavern.db');
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

// Brings any database (ours, or one restored from a backup) up to the current schema.
export function migrate(target: DatabaseSync): void {
  const current = (target.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  if (current > migrations.length) throw new Error('这份数据来自更新版本的一梦，请先更新程序');
  for (let v = current; v < migrations.length; v++) {
    target.exec('BEGIN');
    try {
      target.exec(migrations[v]);
      target.exec(`PRAGMA user_version = ${v + 1}`);
      target.exec('COMMIT');
    } catch (err) {
      target.exec('ROLLBACK');
      throw err;
    }
  }
}

migrate(db);

// Runs `fn` atomically. Nested calls join the transaction already open.
export function transaction<T>(fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
