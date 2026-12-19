import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { migrations } from '../db/migrations';
import { runMigrations } from '../db/migrator';

const EXPECTED_TABLES = [
  'accounts',
  'contacts',
  'customer_tags',
  'customers',
  'deals',
  'expenses',
  'follow_ups',
  'materials',
  'payment_plans',
  'payment_records',
  'schema_migrations',
  'sessions',
  'tags',
];

describe('初始数据结构与迁移', () => {
  it('执行全部迁移后建表完成且可重复执行', () => {
    const db = new DatabaseSync(':memory:');
    try {
      const first = runMigrations(db, migrations);
      expect(first.currentVersion).toBe(3);
      expect(first.appliedVersions).toEqual([1, 2, 3]);
      const rows = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name ASC")
        .all() as unknown as Array<{ name: string }>;
      const names = rows.map((row) => row.name);
      for (const table of EXPECTED_TABLES) {
        expect(names).toContain(table);
      }
      const second = runMigrations(db, migrations);
      expect(second).toEqual({ appliedVersions: [], currentVersion: 3 });
    } finally {
      db.close();
    }
  });

  it('数据库约束兜底校验非法阶段、金额、外键与主联系人唯一性', () => {
    const db = new DatabaseSync(':memory:');
    try {
      db.exec('PRAGMA foreign_keys = ON;');
      runMigrations(db, migrations);
      db.exec(
        "INSERT INTO accounts (username, password_hash, created_at, updated_at) VALUES ('a', 'h', 't', 't')",
      );
      expect(() =>
        db
          .prepare(
            "INSERT INTO customers (account_id, name, stage, lost_reason, created_at, updated_at) VALUES (1, '客户', 'lost', NULL, 't', 't')",
          )
          .run(),
      ).toThrow();
      expect(() =>
        db
          .prepare(
            "INSERT INTO customers (account_id, name, stage, lost_reason, created_at, updated_at) VALUES (1, '客户', 'lost', '   ', 't', 't')",
          )
          .run(),
      ).toThrow();
      expect(() =>
        db
          .prepare(
            "INSERT INTO customers (account_id, name, stage, lost_reason, created_at, updated_at) VALUES (1, '客户', 'invalid', NULL, 't', 't')",
          )
          .run(),
      ).toThrow();
      expect(() =>
        db
          .prepare(
            "INSERT INTO customers (account_id, name, created_at, updated_at) VALUES (999, '客户', 't', 't')",
          )
          .run(),
      ).toThrow();

      db.exec(
        "INSERT INTO customers (account_id, name, stage, lost_reason, created_at, updated_at) VALUES (1, '客户', 'lost', '价格原因', 't', 't')",
      );
      expect(() =>
        db
          .prepare(
            "INSERT INTO deals (account_id, customer_id, name, deal_date, amount_cents, created_at, updated_at) VALUES (1, 1, '成交', '2026-12-18', 0, 't', 't')",
          )
          .run(),
      ).toThrow();
      expect(() =>
        db
          .prepare(
            "INSERT INTO contacts (account_id, customer_id, name, is_primary, created_at, updated_at) VALUES (1, 1, '甲', 1, 't', 't')",
          )
          .run(),
      ).not.toThrow();
      expect(() =>
        db
          .prepare(
            "INSERT INTO contacts (account_id, customer_id, name, is_primary, created_at, updated_at) VALUES (1, 1, '乙', 1, 't', 't')",
          )
          .run(),
      ).toThrow();
      expect(() =>
        db
          .prepare(
            "INSERT INTO expenses (account_id, customer_id, deal_id, expense_date, category, amount_cents, description, payer, reimbursement_status, created_at, updated_at) VALUES (1, 1, 1, '2026-12-18', 'gift', 100, '礼品', 'personal_self', 'pending', 't', 't')",
          )
          .run(),
      ).toThrow();
    } finally {
      db.close();
    }
  });
});
