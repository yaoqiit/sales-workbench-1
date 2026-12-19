import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function openDatabase(filePath: string): DatabaseSync {
  const isMemory = filePath === ':memory:';
  const resolvedPath = isMemory ? filePath : resolve(filePath);
  if (!isMemory) {
    mkdirSync(dirname(resolvedPath), { recursive: true });
  }
  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  if (!isMemory) {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  return db;
}
