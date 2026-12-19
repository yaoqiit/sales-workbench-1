import {
  CUSTOMER_LIST_SORT_FIELDS,
  CUSTOMER_LIST_SORT_ORDERS,
  type CustomerDetailData,
  type CustomerDuplicateCheckData,
  type CustomerDuplicateCheckInput,
  type CustomerDuplicateNameMatch,
  type CustomerDuplicatePhoneMatch,
  type CustomerListData,
  type CustomerListItem,
  type CustomerListQuery,
} from '../../shared/api';
import {
  CUSTOMER_INTENTIONS,
  CUSTOMER_SOURCES,
  CUSTOMER_STAGES,
  CUSTOMER_TYPES,
  type Customer,
  type CustomerIntention,
  type CustomerSource,
  type CustomerStage,
  type CustomerType,
} from '../../shared/domain';
import { withTransaction } from '../db/transaction';
import { businessRuleError, notFoundError, validationError } from '../errors';
import { listContacts, listPrimaryContactsByCustomerIds } from './contacts';
import type { ServiceContext } from './context';
import { listCustomerTags, listTagsByCustomerIds, setCustomerTags } from './tags';
import {
  assertId,
  validateEnum,
  validateFreeText,
  validateOptionalPhone,
  validateOptionalText,
  validateRequiredText,
  validateTagIds,
} from './validation';

interface CustomerRow {
  id: number;
  account_id: number;
  name: string;
  type: CustomerType;
  stage: CustomerStage;
  intention: CustomerIntention;
  source: CustomerSource;
  industry: string;
  lost_reason: string | null;
  remark: string;
  last_follow_up_at: string | null;
  next_follow_up_date: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustomerCreateInput {
  name: string;
  type?: CustomerType;
  stage?: CustomerStage;
  intention?: CustomerIntention;
  source?: CustomerSource;
  industry?: string;
  remark?: string;
  tagIds?: readonly number[];
}

export interface CustomerUpdateInput {
  name?: string;
  type?: CustomerType;
  stage?: CustomerStage;
  intention?: CustomerIntention;
  source?: CustomerSource;
  industry?: string;
  lostReason?: string | null;
  remark?: string;
  tagIds?: readonly number[];
}

export interface CustomerArchiveCheck {
  activeDealCount: number;
  activeExpenseCount: number;
}

function mapCustomer(row: CustomerRow): Customer {
  return {
    id: Number(row.id),
    accountId: Number(row.account_id),
    name: row.name,
    type: row.type,
    stage: row.stage,
    intention: row.intention,
    source: row.source,
    industry: row.industry,
    lostReason: row.lost_reason,
    remark: row.remark,
    lastFollowUpAt: row.last_follow_up_at,
    nextFollowUpDate: row.next_follow_up_date,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getCustomerRow(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
): CustomerRow | undefined {
  return ctx.db
    .prepare('SELECT * FROM customers WHERE id = ? AND account_id = ?')
    .get(customerId, accountId) as unknown as CustomerRow | undefined;
}

function requireCustomerRow(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
): CustomerRow {
  const row = getCustomerRow(ctx, accountId, customerId);
  if (row === undefined) {
    throw notFoundError('客户不存在');
  }
  return row;
}

function assertCustomerNotArchived(row: CustomerRow): void {
  if (row.archived_at !== null) {
    throw businessRuleError('CUSTOMER_ARCHIVED', '客户已归档，请先恢复后再编辑');
  }
}

function hasActiveDeal(ctx: ServiceContext, accountId: number, customerId: number): boolean {
  const row = ctx.db
    .prepare(
      "SELECT 1 AS found FROM deals WHERE account_id = ? AND customer_id = ? AND status = 'active' LIMIT 1",
    )
    .get(accountId, customerId) as unknown as { found: number } | undefined;
  return row !== undefined;
}

function countActiveExpensesForCustomer(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
): number {
  const row = ctx.db
    .prepare(
      `SELECT COUNT(*) AS total FROM expenses
       WHERE account_id = ? AND status = 'active'
         AND (
           customer_id = ?
           OR deal_id IN (SELECT id FROM deals WHERE account_id = ? AND customer_id = ?)
         )`,
    )
    .get(accountId, customerId, accountId, customerId) as unknown as { total: number };
  return Number(row.total);
}

function countActiveDealsForCustomer(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
): number {
  const row = ctx.db
    .prepare(
      "SELECT COUNT(*) AS total FROM deals WHERE account_id = ? AND customer_id = ? AND status = 'active'",
    )
    .get(accountId, customerId) as unknown as { total: number };
  return Number(row.total);
}

export function getCustomer(ctx: ServiceContext, accountId: number, customerId: number): Customer {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('customerId', customerId, '客户 ID');
  return mapCustomer(requireCustomerRow(ctx, account, id));
}

export function getCustomerTags(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
): ReturnType<typeof listCustomerTags> {
  return listCustomerTags(ctx, accountId, customerId);
}

export function createCustomer(
  ctx: ServiceContext,
  accountId: number,
  input: CustomerCreateInput,
): Customer {
  const account = assertId('accountId', accountId, '账号 ID');
  const name = validateRequiredText('name', input.name, 100, '客户名称');
  const type = validateEnum('type', input.type ?? 'enterprise', CUSTOMER_TYPES, '客户类型');
  const stage = validateEnum('stage', input.stage ?? 'potential', CUSTOMER_STAGES, '客户阶段');
  if (stage === 'won') {
    throw validationError('stage', '新建客户不允许直接选择已成交，请通过创建成交单完成');
  }
  if (stage === 'lost') {
    throw validationError('stage', '新建客户阶段只能为潜在、跟进中或暂停');
  }
  const intention = validateEnum(
    'intention',
    input.intention ?? 'medium',
    CUSTOMER_INTENTIONS,
    '意向等级',
  );
  const source = validateEnum('source', input.source ?? 'other', CUSTOMER_SOURCES, '客户来源');
  const industry =
    input.industry === undefined
      ? ''
      : validateFreeText('industry', input.industry, Number.MAX_SAFE_INTEGER, '所属行业');
  const remark =
    input.remark === undefined ? '' : validateFreeText('remark', input.remark, 1000, '备注');
  const tagIds = validateTagIds(input.tagIds);
  const now = ctx.clock.now().toISOString();
  const id = withTransaction(ctx.db, () => {
    const result = ctx.db
      .prepare(
        `INSERT INTO customers
          (account_id, name, type, stage, intention, source, industry, lost_reason, remark, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      )
      .run(account, name, type, stage, intention, source, industry, remark, now, now);
    const customerId = Number(result.lastInsertRowid);
    if (input.tagIds !== undefined) {
      setCustomerTags(ctx, account, customerId, tagIds);
    }
    return customerId;
  });
  return getCustomer(ctx, account, id);
}

export function updateCustomer(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
  input: CustomerUpdateInput,
): Customer {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('customerId', customerId, '客户 ID');
  const existing = requireCustomerRow(ctx, account, id);
  assertCustomerNotArchived(existing);

  const name =
    input.name === undefined
      ? existing.name
      : validateRequiredText('name', input.name, 100, '客户名称');
  const type =
    input.type === undefined
      ? existing.type
      : validateEnum('type', input.type, CUSTOMER_TYPES, '客户类型');
  const intention =
    input.intention === undefined
      ? existing.intention
      : validateEnum('intention', input.intention, CUSTOMER_INTENTIONS, '意向等级');
  const source =
    input.source === undefined
      ? existing.source
      : validateEnum('source', input.source, CUSTOMER_SOURCES, '客户来源');
  const industry =
    input.industry === undefined
      ? existing.industry
      : validateFreeText('industry', input.industry, Number.MAX_SAFE_INTEGER, '所属行业');
  const remark =
    input.remark === undefined
      ? existing.remark
      : validateFreeText('remark', input.remark, 1000, '备注');

  const nextStage =
    input.stage === undefined
      ? existing.stage
      : validateEnum('stage', input.stage, CUSTOMER_STAGES, '客户阶段');
  const activeDeal = hasActiveDeal(ctx, account, id);
  if (activeDeal && nextStage !== 'won') {
    throw businessRuleError('CUSTOMER_STAGE_LOCKED', '客户存在生效成交单，阶段锁定为已成交');
  }
  if (!activeDeal && nextStage !== existing.stage && nextStage === 'won') {
    throw validationError('stage', '客户阶段不能直接修改为已成交，请通过创建成交单完成');
  }

  let lostReason: string | null = null;
  if (nextStage === 'lost') {
    const rawReason = input.lostReason !== undefined ? input.lostReason : existing.lost_reason;
    if (rawReason === null || rawReason === undefined) {
      throw validationError('lostReason', '阶段为流失时必须填写流失原因');
    }
    lostReason = validateRequiredText('lostReason', rawReason, 500, '流失原因');
  }
  const tagIds = input.tagIds === undefined ? undefined : validateTagIds(input.tagIds);
  const now = ctx.clock.now().toISOString();

  withTransaction(ctx.db, () => {
    ctx.db
      .prepare(
        `UPDATE customers SET
           name = ?, type = ?, stage = ?, intention = ?, source = ?,
           industry = ?, lost_reason = ?, remark = ?, updated_at = ?
         WHERE id = ? AND account_id = ?`,
      )
      .run(
        name,
        type,
        nextStage,
        intention,
        source,
        industry,
        lostReason,
        remark,
        now,
        id,
        account,
      );
    if (tagIds !== undefined) {
      setCustomerTags(ctx, account, id, tagIds);
    }
  });
  return getCustomer(ctx, account, id);
}

export function getCustomerArchiveCheck(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
): CustomerArchiveCheck {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('customerId', customerId, '客户 ID');
  requireCustomerRow(ctx, account, id);
  return {
    activeDealCount: countActiveDealsForCustomer(ctx, account, id),
    activeExpenseCount: countActiveExpensesForCustomer(ctx, account, id),
  };
}

export function archiveCustomer(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
): Customer {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('customerId', customerId, '客户 ID');
  const existing = requireCustomerRow(ctx, account, id);
  if (existing.archived_at !== null) {
    throw businessRuleError('CUSTOMER_ALREADY_ARCHIVED', '客户已归档');
  }
  if (countActiveDealsForCustomer(ctx, account, id) > 0) {
    throw businessRuleError('CUSTOMER_HAS_ACTIVE_DEAL', '客户存在生效成交单，不能归档');
  }
  if (countActiveExpensesForCustomer(ctx, account, id) > 0) {
    throw businessRuleError('CUSTOMER_HAS_ACTIVE_EXPENSE', '客户存在生效关联费用，不能归档');
  }
  const now = ctx.clock.now().toISOString();
  ctx.db
    .prepare('UPDATE customers SET archived_at = ?, updated_at = ? WHERE id = ? AND account_id = ?')
    .run(now, now, id, account);
  return getCustomer(ctx, account, id);
}

export function restoreCustomer(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
): Customer {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('customerId', customerId, '客户 ID');
  const existing = requireCustomerRow(ctx, account, id);
  if (existing.archived_at === null) {
    throw businessRuleError('CUSTOMER_NOT_ARCHIVED', '客户未归档，无需恢复');
  }
  const now = ctx.clock.now().toISOString();
  ctx.db
    .prepare(
      'UPDATE customers SET archived_at = NULL, updated_at = ? WHERE id = ? AND account_id = ?',
    )
    .run(now, id, account);
  return getCustomer(ctx, account, id);
}

export function getCustomerDetail(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
): Omit<CustomerDetailData, 'metrics'> {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('customerId', customerId, '客户 ID');
  requireCustomerRow(ctx, account, id);
  return {
    customer: getCustomer(ctx, account, id),
    tags: listCustomerTags(ctx, account, id),
    contacts: listContacts(ctx, account, id),
  };
}

const PAGE_SIZE_DEFAULT = 20;
const PAGE_SIZE_MAX = 100;

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function resolvePositiveInteger(
  field: string,
  value: unknown,
  fallback: number,
  label: string,
): number {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw validationError(field, `${label}不合法`);
  }
  return value;
}

export function listCustomers(
  ctx: ServiceContext,
  accountId: number,
  input: CustomerListQuery = {},
): CustomerListData {
  const account = assertId('accountId', accountId, '账号 ID');
  const archived =
    input.archived === undefined
      ? false
      : validateBoolean('archived', input.archived, '归档状态筛选');
  const keyword = validateKeyword(input.keyword);
  const stage =
    input.stage === undefined
      ? null
      : validateEnum('stage', input.stage, CUSTOMER_STAGES, '客户阶段');
  const intention =
    input.intention === undefined
      ? null
      : validateEnum('intention', input.intention, CUSTOMER_INTENTIONS, '意向等级');
  const source =
    input.source === undefined
      ? null
      : validateEnum('source', input.source, CUSTOMER_SOURCES, '客户来源');
  const tagId = input.tagId === undefined ? null : assertId('tagId', input.tagId, '标签 ID');
  const sortBy = validateEnum(
    'sortBy',
    input.sortBy ?? 'updatedAt',
    CUSTOMER_LIST_SORT_FIELDS,
    '排序字段',
  );
  const defaultOrder = sortBy === 'nextFollowUpDate' ? 'asc' : 'desc';
  const sortOrder = validateEnum(
    'sortOrder',
    input.sortOrder ?? defaultOrder,
    CUSTOMER_LIST_SORT_ORDERS,
    '排序方向',
  );
  const page = resolvePositiveInteger('page', input.page, 1, '页码');
  const pageSize = resolvePositiveInteger(
    'pageSize',
    input.pageSize,
    PAGE_SIZE_DEFAULT,
    '每页条数',
  );
  if (pageSize > PAGE_SIZE_MAX) {
    throw validationError('pageSize', `每页条数不能超过 ${PAGE_SIZE_MAX}`);
  }

  const conditions: string[] = ['c.account_id = ?'];
  const params: Array<string | number | null> = [account];
  if (archived) {
    conditions.push('c.archived_at IS NOT NULL');
  } else {
    conditions.push('c.archived_at IS NULL');
  }
  if (stage !== null) {
    conditions.push('c.stage = ?');
    params.push(stage);
  }
  if (intention !== null) {
    conditions.push('c.intention = ?');
    params.push(intention);
  }
  if (source !== null) {
    conditions.push('c.source = ?');
    params.push(source);
  }
  if (tagId !== null) {
    conditions.push(
      `EXISTS (
         SELECT 1 FROM customer_tags ctg
         JOIN tags t ON t.id = ctg.tag_id AND t.account_id = c.account_id
         WHERE ctg.customer_id = c.id AND ctg.tag_id = ?
       )`,
    );
    params.push(tagId);
  }
  if (keyword !== '') {
    const pattern = `%${escapeLikePattern(keyword)}%`;
    conditions.push(
      `(c.name LIKE ? ESCAPE '\\'
        OR EXISTS (
          SELECT 1 FROM contacts ct
          WHERE ct.account_id = c.account_id AND ct.customer_id = c.id
            AND (ct.name LIKE ? ESCAPE '\\' OR ct.phone LIKE ? ESCAPE '\\' OR ct.wechat LIKE ? ESCAPE '\\')
        ))`,
    );
    params.push(pattern, pattern, pattern, pattern);
  }

  const whereClause = conditions.join(' AND ');
  const totalRow = ctx.db
    .prepare(`SELECT COUNT(*) AS total FROM customers c WHERE ${whereClause}`)
    .get(...params) as unknown as { total: number };
  const total = Number(totalRow.total);

  const direction = sortOrder === 'asc' ? 'ASC' : 'DESC';
  let orderBy: string;
  switch (sortBy) {
    case 'lastFollowUpAt':
      orderBy = `(c.last_follow_up_at IS NULL) ASC, c.last_follow_up_at ${direction}, c.id DESC`;
      break;
    case 'nextFollowUpDate':
      orderBy = `(c.next_follow_up_date IS NULL) ASC, c.next_follow_up_date ${direction}, c.id DESC`;
      break;
    case 'createdAt':
      orderBy = `c.created_at ${direction}, c.id DESC`;
      break;
    case 'updatedAt':
    default:
      orderBy = `c.updated_at ${direction}, c.id DESC`;
      break;
  }

  const offset = (page - 1) * pageSize;
  const rows = ctx.db
    .prepare(
      `SELECT c.* FROM customers c WHERE ${whereClause} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
    )
    .all(...params, pageSize, offset) as unknown as CustomerRow[];
  const ids = rows.map((row) => Number(row.id));
  const tagsByCustomer = listTagsByCustomerIds(ctx, account, ids);
  const primaryContacts = listPrimaryContactsByCustomerIds(ctx, account, ids);
  const items: CustomerListItem[] = rows.map((row) => {
    const id = Number(row.id);
    return {
      ...mapCustomer(row),
      tags: tagsByCustomer.get(id) ?? [],
      primaryContact: primaryContacts.get(id) ?? null,
    };
  });
  return { items, total, page, pageSize };
}

function validateBoolean(field: string, value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') {
    throw validationError(field, `${label}格式不正确`);
  }
  return value;
}

function validateKeyword(value: unknown): string {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value !== 'string') {
    throw validationError('keyword', '关键词格式不正确');
  }
  return value.trim();
}

/**
 * 客户重复检查：同名客户或相同联系人手机号仅作“可能重复”提示，不阻止保存。
 * 已归档客户不参与匹配。
 */
export function checkCustomerDuplicates(
  ctx: ServiceContext,
  accountId: number,
  input: CustomerDuplicateCheckInput = {},
): CustomerDuplicateCheckData {
  const account = assertId('accountId', accountId, '账号 ID');
  const name =
    input.name === undefined || input.name === null
      ? ''
      : validateOptionalText('name', input.name, 100, '客户名称');
  const phone = validateOptionalPhone('phone', input.phone, '手机号');
  const excludeCustomerId =
    input.excludeCustomerId === undefined || input.excludeCustomerId === null
      ? null
      : assertId('excludeCustomerId', input.excludeCustomerId, '客户 ID');

  const nameRows =
    name === ''
      ? []
      : (ctx.db
          .prepare(
            `SELECT id, name, stage FROM customers
             WHERE account_id = ? AND archived_at IS NULL AND name = ?
               AND (? IS NULL OR id <> ?)
             ORDER BY id ASC`,
          )
          .all(account, name, excludeCustomerId, excludeCustomerId) as unknown as Array<{
          id: number;
          name: string;
          stage: CustomerStage;
        }>);
  const nameMatches: CustomerDuplicateNameMatch[] = nameRows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    stage: row.stage,
  }));

  const phoneRows =
    phone === null
      ? []
      : (ctx.db
          .prepare(
            `SELECT ct.id AS contact_id, ct.name AS contact_name, ct.phone AS phone,
                    c.id AS customer_id, c.name AS customer_name
             FROM contacts ct
             JOIN customers c ON c.id = ct.customer_id AND c.account_id = ct.account_id
             WHERE ct.account_id = ? AND ct.phone = ? AND c.archived_at IS NULL
               AND (? IS NULL OR c.id <> ?)
             ORDER BY ct.id ASC`,
          )
          .all(account, phone, excludeCustomerId, excludeCustomerId) as unknown as Array<{
          contact_id: number;
          contact_name: string;
          phone: string;
          customer_id: number;
          customer_name: string;
        }>);
  const phoneMatches: CustomerDuplicatePhoneMatch[] = phoneRows.map((row) => ({
    customerId: Number(row.customer_id),
    customerName: row.customer_name,
    contactId: Number(row.contact_id),
    contactName: row.contact_name,
    phone: row.phone,
  }));

  return {
    possibleDuplicate: nameMatches.length > 0 || phoneMatches.length > 0,
    nameMatches,
    phoneMatches,
  };
}

export function listCustomerOptions(ctx: ServiceContext, accountId: number) {
  const account = assertId('accountId', accountId, '账号 ID');
  const rows = ctx.db
    .prepare(
      `SELECT id, name, stage, intention
       FROM customers
       WHERE account_id = ? AND archived_at IS NULL
       ORDER BY updated_at DESC, id DESC`,
    )
    .all(account) as unknown as Array<{
    id: number;
    name: string;
    stage: CustomerStage;
    intention: CustomerIntention;
  }>;
  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    stage: row.stage,
    intention: row.intention,
  }));
}
