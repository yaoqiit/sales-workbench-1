import type { Migration } from '../migrator';

export const authSessionsMigration: Migration = {
  version: 2,
  name: 'auth_sessions',
  up(db) {
    db.exec(`
      CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY CHECK (length(token_hash) = 64),
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );
      CREATE INDEX idx_sessions_account ON sessions(account_id);
      CREATE INDEX idx_sessions_expires ON sessions(expires_at);
    `);
  },
};
