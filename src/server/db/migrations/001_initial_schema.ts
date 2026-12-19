import type { Migration } from '../migrator';

export const initialSchemaMigration: Migration = {
  version: 1,
  name: 'initial_schema',
  up(db) {
    db.exec(`
      CREATE TABLE accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE CHECK (length(trim(username)) > 0 AND length(username) <= 50),
        password_hash TEXT NOT NULL CHECK (length(trim(password_hash)) > 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE customers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id),
        name TEXT NOT NULL CHECK (length(trim(name)) > 0 AND length(name) <= 100),
        type TEXT NOT NULL DEFAULT 'enterprise'
          CHECK (type IN ('enterprise', 'individual')),
        stage TEXT NOT NULL DEFAULT 'potential'
          CHECK (stage IN ('potential', 'following', 'won', 'paused', 'lost')),
        intention TEXT NOT NULL DEFAULT 'medium'
          CHECK (intention IN ('high', 'medium', 'low')),
        source TEXT NOT NULL DEFAULT 'other'
          CHECK (source IN ('referral', 'online', 'exhibition', 'cold_call', 'cold_visit', 'other')),
        industry TEXT NOT NULL DEFAULT '',
        lost_reason TEXT,
        remark TEXT NOT NULL DEFAULT '' CHECK (length(remark) <= 1000),
        last_follow_up_at TEXT,
        next_follow_up_date TEXT,
        archived_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (stage <> 'lost' OR (lost_reason IS NOT NULL AND length(trim(lost_reason)) > 0))
      );
      CREATE INDEX idx_customers_account_archived ON customers(account_id, archived_at);
      CREATE INDEX idx_customers_account_name ON customers(account_id, name);

      CREATE TABLE tags (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id),
        name TEXT NOT NULL CHECK (length(trim(name)) > 0 AND length(name) <= 50),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (account_id, name)
      );

      CREATE TABLE customer_tags (
        customer_id INTEGER NOT NULL REFERENCES customers(id),
        tag_id INTEGER NOT NULL REFERENCES tags(id),
        created_at TEXT NOT NULL,
        PRIMARY KEY (customer_id, tag_id)
      );
      CREATE INDEX idx_customer_tags_tag ON customer_tags(tag_id);

      CREATE TABLE contacts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id),
        customer_id INTEGER NOT NULL REFERENCES customers(id),
        name TEXT NOT NULL CHECK (length(trim(name)) > 0 AND length(name) <= 50),
        phone TEXT,
        wechat TEXT NOT NULL DEFAULT '',
        role_title TEXT NOT NULL DEFAULT '',
        is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
        remark TEXT NOT NULL DEFAULT '' CHECK (length(remark) <= 500),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX idx_contacts_one_primary ON contacts(customer_id) WHERE is_primary = 1;
      CREATE INDEX idx_contacts_customer ON contacts(customer_id);
      CREATE INDEX idx_contacts_account_phone ON contacts(account_id, phone);

      CREATE TABLE deals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id),
        customer_id INTEGER NOT NULL REFERENCES customers(id),
        name TEXT NOT NULL CHECK (length(trim(name)) > 0 AND length(name) <= 100),
        deal_date TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK (amount_cents > 0 AND amount_cents <= 9999999999),
        remark TEXT NOT NULL DEFAULT '' CHECK (length(remark) <= 1000),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'voided')),
        voided_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_deals_account_status ON deals(account_id, status);
      CREATE INDEX idx_deals_customer_status ON deals(customer_id, status);
      CREATE INDEX idx_deals_account_deal_date ON deals(account_id, deal_date);

      CREATE TABLE payment_plans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id),
        deal_id INTEGER NOT NULL REFERENCES deals(id),
        name TEXT NOT NULL DEFAULT '' CHECK (length(name) <= 50),
        amount_cents INTEGER NOT NULL CHECK (amount_cents > 0 AND amount_cents <= 9999999999),
        due_date TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_payment_plans_deal_due ON payment_plans(deal_id, due_date, created_at);

      CREATE TABLE payment_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id),
        deal_id INTEGER NOT NULL REFERENCES deals(id),
        payment_date TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK (amount_cents > 0 AND amount_cents <= 9999999999),
        method TEXT NOT NULL
          CHECK (method IN ('bank_transfer', 'wechat', 'alipay', 'cash', 'acceptance_bill', 'other')),
        reference_no TEXT NOT NULL DEFAULT '' CHECK (length(reference_no) <= 100),
        remark TEXT NOT NULL DEFAULT '' CHECK (length(remark) <= 500),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'voided')),
        voided_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_payment_records_deal_status ON payment_records(deal_id, status);
      CREATE INDEX idx_payment_records_account_date ON payment_records(account_id, payment_date);

      CREATE TABLE expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id),
        customer_id INTEGER REFERENCES customers(id),
        deal_id INTEGER REFERENCES deals(id),
        expense_date TEXT NOT NULL,
        category TEXT NOT NULL
          CHECK (category IN ('business_entertainment', 'travel', 'gift', 'sample', 'promotion', 'office_communication', 'other')),
        amount_cents INTEGER NOT NULL CHECK (amount_cents > 0 AND amount_cents <= 9999999999),
        description TEXT NOT NULL CHECK (length(trim(description)) > 0 AND length(description) <= 200),
        payer TEXT NOT NULL
          CHECK (payer IN ('personal_advance', 'personal_self', 'company_direct')),
        reimbursement_status TEXT NOT NULL
          CHECK (reimbursement_status IN ('pending', 'reimbursed', 'not_required')),
        merchant TEXT NOT NULL DEFAULT '' CHECK (length(merchant) <= 100),
        remark TEXT NOT NULL DEFAULT '' CHECK (length(remark) <= 500),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'voided')),
        voided_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (deal_id IS NULL OR customer_id IS NOT NULL),
        CHECK (
          (payer = 'personal_advance' AND reimbursement_status IN ('pending', 'reimbursed'))
          OR (payer <> 'personal_advance' AND reimbursement_status = 'not_required')
        )
      );
      CREATE INDEX idx_expenses_account_date ON expenses(account_id, expense_date);
      CREATE INDEX idx_expenses_customer_status ON expenses(customer_id, status);
      CREATE INDEX idx_expenses_deal_status ON expenses(deal_id, status);

      CREATE TABLE follow_ups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id),
        customer_id INTEGER NOT NULL REFERENCES customers(id),
        deal_id INTEGER REFERENCES deals(id),
        follow_up_at TEXT NOT NULL,
        method TEXT NOT NULL CHECK (method IN ('phone', 'wechat', 'meeting', 'email', 'other')),
        content TEXT NOT NULL CHECK (length(trim(content)) > 0 AND length(content) <= 2000),
        feedback TEXT NOT NULL DEFAULT '' CHECK (length(feedback) <= 500),
        next_follow_up_date TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_follow_ups_customer_at ON follow_ups(customer_id, follow_up_at);
      CREATE INDEX idx_follow_ups_account_at ON follow_ups(account_id, follow_up_at);
      CREATE INDEX idx_follow_ups_deal ON follow_ups(deal_id);
    `);
  },
};
