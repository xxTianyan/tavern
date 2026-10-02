import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dataDir } from '../config.ts';
import { migrations } from './migrations.ts';

mkdirSync(dataDir, { recursive: true });

export const db = new DatabaseSync(dataDir + 'tavern.db');
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

const current = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
for (let v = current; v < migrations.length; v++) {
  db.exec('BEGIN');
  try {
    db.exec(migrations[v]);
    db.exec(`PRAGMA user_version = ${v + 1}`);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function transaction<T>(fn: () => T): T {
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
