import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { runMigrations, type Migration } from '../db/migrator';

function createMemoryDb(): DatabaseSync {
  return new DatabaseSync(':memory:');
}

describe('数据库迁移机制', () => {
  it('按版本号顺序执行、记录版本且重复执行幂等', () => {
    const db = createMemoryDb();
    try {
      const executed: string[] = [];
      const migrations: Migration[] = [
        {
          version: 2,
          name: 'create_second',
          up: (database) => {
            database.exec('CREATE TABLE t2 (id INTEGER PRIMARY KEY)');
            executed.push('2');
          },
        },
        {
          version: 1,
          name: 'create_first',
          up: (database) => {
            database.exec('CREATE TABLE t1 (id INTEGER PRIMARY KEY)');
            executed.push('1');
          },
        },
      ];
      const fixedNow = () => '2026-12-18T00:00:00.000Z';

      const first = runMigrations(db, migrations, fixedNow);
      expect(first).toEqual({ appliedVersions: [1, 2], currentVersion: 2 });
      expect(executed).toEqual(['1', '2']);

      const rows = db
        .prepare('SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC')
        .all() as unknown as Array<{ version: number; name: string; applied_at: string }>;
      expect(rows).toEqual([
        { version: 1, name: 'create_first', applied_at: '2026-12-18T00:00:00.000Z' },
        { version: 2, name: 'create_second', applied_at: '2026-12-18T00:00:00.000Z' },
      ]);

      const second = runMigrations(db, migrations, fixedNow);
      expect(second).toEqual({ appliedVersions: [], currentVersion: 2 });
      expect(executed).toEqual(['1', '2']);
    } finally {
      db.close();
    }
  });

  it('迁移失败时回滚 DDL 且不记录版本', () => {
    const db = createMemoryDb();
    try {
      const broken: Migration[] = [
        {
          version: 1,
          name: 'broken',
          up: (database) => {
            database.exec('CREATE TABLE half_done (id INTEGER PRIMARY KEY)');
            throw new Error('boom');
          },
        },
      ];
      expect(() => runMigrations(db, broken)).toThrow('boom');

      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'half_done'")
        .all();
      expect(tables).toHaveLength(0);

      const versions = db.prepare('SELECT version FROM schema_migrations').all();
      expect(versions).toHaveLength(0);
    } finally {
      db.close();
    }
  });

  it('拒绝重复版本号与非法版本号', () => {
    const db = createMemoryDb();
    try {
      const duplicated: Migration[] = [
        { version: 1, name: 'a', up: () => undefined },
        { version: 1, name: 'b', up: () => undefined },
      ];
      expect(() => runMigrations(db, duplicated)).toThrow('迁移版本号重复');

      expect(() => runMigrations(db, [{ version: 0, name: 'bad', up: () => undefined }])).toThrow(
        '迁移版本号必须为正整数',
      );
    } finally {
      db.close();
    }
  });

  it('空迁移列表返回当前版本 0', () => {
    const db = createMemoryDb();
    try {
      expect(runMigrations(db, [])).toEqual({ appliedVersions: [], currentVersion: 0 });
    } finally {
      db.close();
    }
  });
});
