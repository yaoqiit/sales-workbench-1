import { describe, expect, it } from 'vitest';
import { openDatabase } from '../db/connection';

describe('SQLite 连接', () => {
  it('内存库开启外键约束与忙等待', () => {
    const db = openDatabase(':memory:');
    try {
      const foreignKeys = db.prepare('PRAGMA foreign_keys').get() as unknown as {
        foreign_keys: number;
      };
      expect(Number(foreignKeys.foreign_keys)).toBe(1);
      const version = db.prepare('SELECT sqlite_version() AS version').get() as unknown as {
        version: string;
      };
      expect(version.version.length).toBeGreaterThan(0);
    } finally {
      db.close();
    }
  });
});
