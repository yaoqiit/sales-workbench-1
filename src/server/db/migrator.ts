import type { DatabaseSync } from 'node:sqlite';

export interface Migration {
  version: number;
  name: string;
  up(db: DatabaseSync): void;
}

export interface MigrationResult {
  appliedVersions: number[];
  currentVersion: number;
}

export function runMigrations(
  db: DatabaseSync,
  migrations: readonly Migration[],
  nowIso: () => string = () => new Date().toISOString(),
): MigrationResult {
  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  const seen = new Set<number>();
  for (const migration of sorted) {
    if (!Number.isInteger(migration.version) || migration.version <= 0) {
      throw new Error(`迁移版本号必须为正整数: ${migration.version}`);
    }
    if (seen.has(migration.version)) {
      throw new Error(`迁移版本号重复: ${migration.version}`);
    }
    seen.add(migration.version);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db
    .prepare('SELECT version FROM schema_migrations ORDER BY version ASC')
    .all() as unknown as Array<{ version: number }>;
  const appliedSet = new Set(appliedRows.map((row) => Number(row.version)));

  const appliedVersions: number[] = [];
  for (const migration of sorted) {
    if (appliedSet.has(migration.version)) {
      continue;
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      migration.up(db);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        migration.version,
        migration.name,
        nowIso(),
      );
      db.exec('COMMIT');
      appliedVersions.push(migration.version);
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // 保留原始迁移错误
      }
      throw error;
    }
  }

  const versions = db
    .prepare('SELECT version FROM schema_migrations ORDER BY version ASC')
    .all() as unknown as Array<{ version: number }>;
  const lastRow = versions[versions.length - 1];
  const currentVersion = lastRow === undefined ? 0 : Number(lastRow.version);
  return { appliedVersions, currentVersion };
}
