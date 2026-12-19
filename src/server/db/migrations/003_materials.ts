import type { Migration } from '../migrator';

export const materialsMigration: Migration = {
  version: 3,
  name: 'materials',
  up(db) {
    db.exec(`
      CREATE TABLE materials (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        customer_id INTEGER REFERENCES customers(id),
        name TEXT NOT NULL CHECK (length(trim(name)) > 0 AND length(name) <= 100),
        category TEXT NOT NULL
          CHECK (category IN ('product', 'quote', 'contract', 'voucher', 'other')),
        original_file_name TEXT NOT NULL CHECK (length(trim(original_file_name)) > 0 AND length(original_file_name) <= 255),
        stored_file_name TEXT NOT NULL UNIQUE CHECK (length(trim(stored_file_name)) > 0),
        mime_type TEXT NOT NULL CHECK (length(trim(mime_type)) > 0),
        size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
        remark TEXT NOT NULL DEFAULT '' CHECK (length(remark) <= 500),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_materials_account_created ON materials(account_id, created_at);
      CREATE INDEX idx_materials_customer ON materials(customer_id);
    `);
  },
};
