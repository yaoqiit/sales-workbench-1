import type {
  ContactDuplicateCheckData,
  ContactPhoneDuplicateCheckInput,
  ContactPhoneMatch,
} from '../../shared/api';
import type { Contact } from '../../shared/domain';
import { withTransaction } from '../db/transaction';
import { businessRuleError, notFoundError, validationError } from '../errors';
import type { ServiceContext } from './context';
import {
  assertId,
  validateFreeText,
  validateOptionalPhone,
  validateOptionalText,
  validateRequiredText,
} from './validation';

interface ContactRow {
  id: number;
  account_id: number;
  customer_id: number;
  name: string;
  phone: string | null;
  wechat: string;
  role_title: string;
  is_primary: number;
  remark: string;
  created_at: string;
  updated_at: string;
}

export interface ContactCreateInput {
  name: string;
  phone?: string | null;
  wechat?: string;
  roleTitle?: string;
  isPrimary?: boolean;
  remark?: string;
}

export interface ContactUpdateInput {
  name?: string;
  phone?: string | null;
  wechat?: string;
  roleTitle?: string;
  isPrimary?: boolean;
  remark?: string;
}

function mapContact(row: ContactRow): Contact {
  return {
    id: Number(row.id),
    accountId: Number(row.account_id),
    customerId: Number(row.customer_id),
    name: row.name,
    phone: row.phone,
    wechat: row.wechat,
    roleTitle: row.role_title,
    isPrimary: Number(row.is_primary) === 1,
    remark: row.remark,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function requireCustomerStatus(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
): { archived_at: string | null } {
  const row = ctx.db
    .prepare('SELECT archived_at FROM customers WHERE id = ? AND account_id = ?')
    .get(customerId, accountId) as unknown as { archived_at: string | null } | undefined;
  if (row === undefined) {
    throw notFoundError('客户不存在');
  }
  return row;
}

function getContactRow(
  ctx: ServiceContext,
  accountId: number,
  contactId: number,
): ContactRow | undefined {
  return ctx.db
    .prepare('SELECT * FROM contacts WHERE id = ? AND account_id = ?')
    .get(contactId, accountId) as unknown as ContactRow | undefined;
}

function requireContactRow(ctx: ServiceContext, accountId: number, contactId: number): ContactRow {
  const row = getContactRow(ctx, accountId, contactId);
  if (row === undefined) {
    throw notFoundError('联系人不存在');
  }
  return row;
}

function validateIsPrimary(value: unknown): boolean {
  if (typeof value !== 'boolean') {
    throw validationError('isPrimary', '是否主要联系人格式不正确');
  }
  return value;
}

export function getContact(ctx: ServiceContext, accountId: number, contactId: number): Contact {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('contactId', contactId, '联系人 ID');
  return mapContact(requireContactRow(ctx, account, id));
}

/** 批量查询客户的主要联系人，按客户 ID 分组 */
export function listPrimaryContactsByCustomerIds(
  ctx: ServiceContext,
  accountId: number,
  customerIds: readonly number[],
): Map<number, Contact> {
  const account = assertId('accountId', accountId, '账号 ID');
  const result = new Map<number, Contact>();
  if (customerIds.length === 0) {
    return result;
  }
  const placeholders = customerIds.map(() => '?').join(', ');
  const rows = ctx.db
    .prepare(
      `SELECT * FROM contacts
       WHERE account_id = ? AND is_primary = 1 AND customer_id IN (${placeholders})`,
    )
    .all(account, ...customerIds) as unknown as ContactRow[];
  for (const row of rows) {
    result.set(Number(row.customer_id), mapContact(row));
  }
  return result;
}

/**
 * 联系人手机号重复检查：同客户下重复与其他客户重复均仅作提示，不阻止保存。
 * 已归档客户不参与匹配。
 */
export function checkContactPhoneDuplicates(
  ctx: ServiceContext,
  accountId: number,
  input: ContactPhoneDuplicateCheckInput,
): ContactDuplicateCheckData {
  const account = assertId('accountId', accountId, '账号 ID');
  const customerId = assertId('customerId', input.customerId, '客户 ID');
  const currentCustomer = ctx.db
    .prepare('SELECT name FROM customers WHERE id = ? AND account_id = ?')
    .get(customerId, account) as unknown as { name: string } | undefined;
  if (currentCustomer === undefined) {
    throw notFoundError('客户不存在');
  }
  const phone = validateOptionalPhone('phone', input.phone, '手机号');
  const excludeContactId =
    input.excludeContactId === undefined || input.excludeContactId === null
      ? null
      : assertId('excludeContactId', input.excludeContactId, '联系人 ID');
  if (phone === null) {
    return { possibleDuplicate: false, sameCustomerMatches: [], otherCustomerMatches: [] };
  }
  const rows = ctx.db
    .prepare(
      `SELECT ct.id AS contact_id, ct.name AS contact_name, ct.phone AS phone,
              c.id AS customer_id, c.name AS customer_name
       FROM contacts ct
       JOIN customers c ON c.id = ct.customer_id AND c.account_id = ct.account_id
       WHERE ct.account_id = ? AND ct.phone = ? AND c.archived_at IS NULL
         AND (? IS NULL OR ct.id <> ?)
       ORDER BY ct.id ASC`,
    )
    .all(account, phone, excludeContactId, excludeContactId) as unknown as Array<{
    contact_id: number;
    contact_name: string;
    phone: string;
    customer_id: number;
    customer_name: string;
  }>;
  const sameCustomerMatches: ContactPhoneMatch[] = [];
  const otherCustomerMatches: ContactPhoneMatch[] = [];
  for (const row of rows) {
    const match: ContactPhoneMatch = {
      customerId: Number(row.customer_id),
      customerName: row.customer_name,
      contactId: Number(row.contact_id),
      contactName: row.contact_name,
      phone: row.phone,
    };
    if (match.customerId === customerId) {
      sameCustomerMatches.push(match);
    } else {
      otherCustomerMatches.push(match);
    }
  }
  return {
    possibleDuplicate: sameCustomerMatches.length > 0 || otherCustomerMatches.length > 0,
    sameCustomerMatches,
    otherCustomerMatches,
  };
}

export function listContacts(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
): Contact[] {
  const account = assertId('accountId', accountId, '账号 ID');
  const customer = assertId('customerId', customerId, '客户 ID');
  requireCustomerStatus(ctx, account, customer);
  const rows = ctx.db
    .prepare(
      `SELECT * FROM contacts WHERE account_id = ? AND customer_id = ?
       ORDER BY is_primary DESC, created_at ASC, id ASC`,
    )
    .all(account, customer) as unknown as ContactRow[];
  return rows.map(mapContact);
}

export function createContact(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
  input: ContactCreateInput,
): Contact {
  const account = assertId('accountId', accountId, '账号 ID');
  const customer = assertId('customerId', customerId, '客户 ID');
  const status = requireCustomerStatus(ctx, account, customer);
  if (status.archived_at !== null) {
    throw businessRuleError('CUSTOMER_ARCHIVED', '客户已归档，请先恢复后再编辑');
  }
  const name = validateRequiredText('name', input.name, 50, '联系人姓名');
  const phone = validateOptionalPhone('phone', input.phone, '手机号');
  const wechat =
    input.wechat === undefined ? '' : validateFreeText('wechat', input.wechat, 100, '微信号');
  const roleTitle =
    input.roleTitle === undefined
      ? ''
      : validateFreeText('roleTitle', input.roleTitle, 100, '职务/角色');
  const remark =
    input.remark === undefined ? '' : validateOptionalText('remark', input.remark, 500, '备注');
  const now = ctx.clock.now().toISOString();
  const id = withTransaction(ctx.db, () => {
    let primary: boolean;
    if (input.isPrimary === undefined) {
      const countRow = ctx.db
        .prepare('SELECT COUNT(*) AS total FROM contacts WHERE account_id = ? AND customer_id = ?')
        .get(account, customer) as unknown as { total: number };
      primary = Number(countRow.total) === 0;
    } else {
      primary = validateIsPrimary(input.isPrimary);
    }
    if (primary) {
      ctx.db
        .prepare(
          'UPDATE contacts SET is_primary = 0, updated_at = ? WHERE account_id = ? AND customer_id = ? AND is_primary = 1',
        )
        .run(now, account, customer);
    }
    const result = ctx.db
      .prepare(
        `INSERT INTO contacts
          (account_id, customer_id, name, phone, wechat, role_title, is_primary, remark, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(account, customer, name, phone, wechat, roleTitle, primary ? 1 : 0, remark, now, now);
    return Number(result.lastInsertRowid);
  });
  return getContact(ctx, account, id);
}

export function updateContact(
  ctx: ServiceContext,
  accountId: number,
  contactId: number,
  input: ContactUpdateInput,
): Contact {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('contactId', contactId, '联系人 ID');
  const existing = requireContactRow(ctx, account, id);
  const status = requireCustomerStatus(ctx, account, Number(existing.customer_id));
  if (status.archived_at !== null) {
    throw businessRuleError('CUSTOMER_ARCHIVED', '客户已归档，请先恢复后再编辑');
  }
  const name =
    input.name === undefined
      ? existing.name
      : validateRequiredText('name', input.name, 50, '联系人姓名');
  const phone =
    input.phone === undefined
      ? existing.phone
      : validateOptionalPhone('phone', input.phone, '手机号');
  const wechat =
    input.wechat === undefined
      ? existing.wechat
      : validateFreeText('wechat', input.wechat, 100, '微信号');
  const roleTitle =
    input.roleTitle === undefined
      ? existing.role_title
      : validateFreeText('roleTitle', input.roleTitle, 100, '职务/角色');
  const remark =
    input.remark === undefined
      ? existing.remark
      : validateOptionalText('remark', input.remark, 500, '备注');
  const isPrimary =
    input.isPrimary === undefined
      ? Number(existing.is_primary) === 1
      : validateIsPrimary(input.isPrimary);
  const now = ctx.clock.now().toISOString();

  withTransaction(ctx.db, () => {
    if (isPrimary) {
      ctx.db
        .prepare(
          `UPDATE contacts SET is_primary = 0, updated_at = ?
           WHERE account_id = ? AND customer_id = ? AND is_primary = 1 AND id <> ?`,
        )
        .run(now, account, Number(existing.customer_id), id);
    }
    ctx.db
      .prepare(
        `UPDATE contacts SET
           name = ?, phone = ?, wechat = ?, role_title = ?, is_primary = ?, remark = ?, updated_at = ?
         WHERE id = ? AND account_id = ?`,
      )
      .run(name, phone, wechat, roleTitle, isPrimary ? 1 : 0, remark, now, id, account);
  });
  return getContact(ctx, account, id);
}

export function deleteContact(ctx: ServiceContext, accountId: number, contactId: number): void {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('contactId', contactId, '联系人 ID');
  const existing = requireContactRow(ctx, account, id);
  const status = requireCustomerStatus(ctx, account, Number(existing.customer_id));
  if (status.archived_at !== null) {
    throw businessRuleError('CUSTOMER_ARCHIVED', '客户已归档，请先恢复后再编辑');
  }
  ctx.db.prepare('DELETE FROM contacts WHERE id = ? AND account_id = ?').run(id, account);
}
