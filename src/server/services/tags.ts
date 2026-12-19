import type { Tag } from '../../shared/domain';
import { businessRuleError, notFoundError, validationError } from '../errors';
import type { ServiceContext } from './context';
import { assertId, validateRequiredText } from './validation';

interface TagRow {
  id: number;
  account_id: number;
  name: string;
  created_at: string;
  updated_at: string;
}

function mapTag(row: TagRow): Tag {
  return {
    id: Number(row.id),
    accountId: Number(row.account_id),
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getTagRow(ctx: ServiceContext, accountId: number, tagId: number): TagRow | undefined {
  return ctx.db
    .prepare('SELECT * FROM tags WHERE id = ? AND account_id = ?')
    .get(tagId, accountId) as unknown as TagRow | undefined;
}

function requireTag(ctx: ServiceContext, accountId: number, tagId: number): TagRow {
  const row = getTagRow(ctx, accountId, tagId);
  if (row === undefined) {
    throw notFoundError('标签不存在');
  }
  return row;
}

export function createTag(ctx: ServiceContext, accountId: number, input: { name: string }): Tag {
  const account = assertId('accountId', accountId, '账号 ID');
  const name = validateRequiredText('name', input.name, 50, '标签名称');
  const duplicate = ctx.db
    .prepare('SELECT id FROM tags WHERE account_id = ? AND name = ?')
    .get(account, name) as unknown as { id: number } | undefined;
  if (duplicate !== undefined) {
    throw businessRuleError('TAG_EXISTS', '标签名称已存在');
  }
  const now = ctx.clock.now().toISOString();
  const result = ctx.db
    .prepare('INSERT INTO tags (account_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
    .run(account, name, now, now);
  return mapTag(requireTag(ctx, account, Number(result.lastInsertRowid)));
}

export function listTags(ctx: ServiceContext, accountId: number): Tag[] {
  const account = assertId('accountId', accountId, '账号 ID');
  const rows = ctx.db
    .prepare('SELECT * FROM tags WHERE account_id = ? ORDER BY created_at ASC, id ASC')
    .all(account) as unknown as TagRow[];
  return rows.map(mapTag);
}

export function renameTag(
  ctx: ServiceContext,
  accountId: number,
  tagId: number,
  input: { name: string },
): Tag {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('tagId', tagId, '标签 ID');
  requireTag(ctx, account, id);
  const name = validateRequiredText('name', input.name, 50, '标签名称');
  const duplicate = ctx.db
    .prepare('SELECT id FROM tags WHERE account_id = ? AND name = ? AND id <> ?')
    .get(account, name, id) as unknown as { id: number } | undefined;
  if (duplicate !== undefined) {
    throw businessRuleError('TAG_EXISTS', '标签名称已存在');
  }
  const now = ctx.clock.now().toISOString();
  ctx.db
    .prepare('UPDATE tags SET name = ?, updated_at = ? WHERE id = ? AND account_id = ?')
    .run(name, now, id, account);
  return mapTag(requireTag(ctx, account, id));
}

export function deleteTag(ctx: ServiceContext, accountId: number, tagId: number): void {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('tagId', tagId, '标签 ID');
  requireTag(ctx, account, id);
  ctx.db.prepare('DELETE FROM customer_tags WHERE tag_id = ?').run(id);
  ctx.db.prepare('DELETE FROM tags WHERE id = ? AND account_id = ?').run(id, account);
}

export function listCustomerTags(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
): Tag[] {
  const account = assertId('accountId', accountId, '账号 ID');
  const customer = assertId('customerId', customerId, '客户 ID');
  const owns = ctx.db
    .prepare('SELECT id FROM customers WHERE id = ? AND account_id = ?')
    .get(customer, account) as unknown as { id: number } | undefined;
  if (owns === undefined) {
    throw notFoundError('客户不存在');
  }
  const rows = ctx.db
    .prepare(
      `SELECT t.* FROM tags t
       JOIN customer_tags ct ON ct.tag_id = t.id
       WHERE ct.customer_id = ? AND t.account_id = ?
       ORDER BY t.created_at ASC, t.id ASC`,
    )
    .all(customer, account) as unknown as TagRow[];
  return rows.map(mapTag);
}

/** 批量查询客户标签，按客户 ID 分组（仅返回指定账号下的标签） */
export function listTagsByCustomerIds(
  ctx: ServiceContext,
  accountId: number,
  customerIds: readonly number[],
): Map<number, Tag[]> {
  const account = assertId('accountId', accountId, '账号 ID');
  const result = new Map<number, Tag[]>();
  if (customerIds.length === 0) {
    return result;
  }
  const placeholders = customerIds.map(() => '?').join(', ');
  const rows = ctx.db
    .prepare(
      `SELECT ct.customer_id AS customer_id, t.* FROM tags t
       JOIN customer_tags ct ON ct.tag_id = t.id
       WHERE t.account_id = ? AND ct.customer_id IN (${placeholders})
       ORDER BY t.created_at ASC, t.id ASC`,
    )
    .all(account, ...customerIds) as unknown as Array<TagRow & { customer_id: number }>;
  for (const row of rows) {
    const customerId = Number(row.customer_id);
    const tag = mapTag(row);
    const list = result.get(customerId);
    if (list === undefined) {
      result.set(customerId, [tag]);
    } else {
      list.push(tag);
    }
  }
  return result;
}

/** 覆盖设置客户标签；调用方负责事务边界时可安全嵌套使用语句级操作 */
export function setCustomerTags(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
  tagIds: readonly number[],
): Tag[] {
  const account = assertId('accountId', accountId, '账号 ID');
  const customer = assertId('customerId', customerId, '客户 ID');
  const customerRow = ctx.db
    .prepare('SELECT id, archived_at FROM customers WHERE id = ? AND account_id = ?')
    .get(customer, account) as unknown as { id: number; archived_at: string | null } | undefined;
  if (customerRow === undefined) {
    throw notFoundError('客户不存在');
  }
  if (customerRow.archived_at !== null) {
    throw businessRuleError('CUSTOMER_ARCHIVED', '客户已归档，请先恢复后再编辑');
  }
  if (!Array.isArray(tagIds)) {
    throw validationError('tagIds', '标签列表格式不正确');
  }
  const normalized: number[] = [];
  for (const rawId of tagIds) {
    const id = assertId('tagIds', rawId, '标签 ID');
    const row = getTagRow(ctx, account, id);
    if (row === undefined) {
      throw notFoundError('标签不存在');
    }
    if (!normalized.includes(id)) {
      normalized.push(id);
    }
  }
  const now = ctx.clock.now().toISOString();
  ctx.db.prepare('DELETE FROM customer_tags WHERE customer_id = ?').run(customer);
  const insert = ctx.db.prepare(
    'INSERT INTO customer_tags (customer_id, tag_id, created_at) VALUES (?, ?, ?)',
  );
  for (const tagId of normalized) {
    insert.run(customer, tagId, now);
  }
  return listCustomerTags(ctx, account, customer);
}
