import { FOLLOW_UP_METHODS, type FollowUp, type FollowUpMethod } from '../../shared/domain';
import { withTransaction } from '../db/transaction';
import { businessRuleError, notFoundError, validationError } from '../errors';
import type { ServiceContext } from './context';
import {
  assertId,
  shanghaiDateOfIso,
  validateEnum,
  validateOptionalDateOnly,
  validateOptionalText,
  validateRequiredText,
  validateTimestampNotAfterNow,
} from './validation';

interface FollowUpRow {
  id: number;
  account_id: number;
  customer_id: number;
  deal_id: number | null;
  follow_up_at: string;
  method: FollowUpMethod;
  content: string;
  feedback: string;
  next_follow_up_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface FollowUpCreateInput {
  followUpAt: string;
  method: FollowUpMethod;
  content: string;
  feedback?: string;
  nextFollowUpDate?: string | null;
  dealId?: number | null;
}

export interface FollowUpUpdateInput {
  followUpAt?: string;
  method?: FollowUpMethod;
  content?: string;
  feedback?: string;
  nextFollowUpDate?: string | null;
  dealId?: number | null;
}

function mapFollowUp(row: FollowUpRow): FollowUp {
  return {
    id: Number(row.id),
    accountId: Number(row.account_id),
    customerId: Number(row.customer_id),
    dealId: row.deal_id === null ? null : Number(row.deal_id),
    followUpAt: row.follow_up_at,
    method: row.method,
    content: row.content,
    feedback: row.feedback,
    nextFollowUpDate: row.next_follow_up_date,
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

function getFollowUpRow(
  ctx: ServiceContext,
  accountId: number,
  followUpId: number,
): FollowUpRow | undefined {
  return ctx.db
    .prepare('SELECT * FROM follow_ups WHERE id = ? AND account_id = ?')
    .get(followUpId, accountId) as unknown as FollowUpRow | undefined;
}

function requireFollowUpRow(
  ctx: ServiceContext,
  accountId: number,
  followUpId: number,
): FollowUpRow {
  const row = getFollowUpRow(ctx, accountId, followUpId);
  if (row === undefined) {
    throw notFoundError('跟进记录不存在');
  }
  return row;
}

function validateDealAssociation(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
  dealId: unknown,
): number | null {
  if (dealId === undefined || dealId === null) {
    return null;
  }
  const id = assertId('dealId', dealId, '成交单 ID');
  const row = ctx.db
    .prepare('SELECT customer_id, status FROM deals WHERE id = ? AND account_id = ?')
    .get(id, accountId) as unknown as { customer_id: number; status: string } | undefined;
  if (row === undefined) {
    throw notFoundError('成交单不存在');
  }
  if (Number(row.customer_id) !== customerId) {
    throw validationError('dealId', '关联成交单必须属于当前客户');
  }
  if (row.status !== 'active') {
    throw validationError('dealId', '只能关联当前客户名下的生效成交单');
  }
  return id;
}

function validateNextFollowUpDate(
  nextFollowUpDate: string | null,
  followUpAtIso: string,
): string | null {
  if (nextFollowUpDate === null) {
    return null;
  }
  const followUpDate = shanghaiDateOfIso(followUpAtIso);
  if (nextFollowUpDate < followUpDate) {
    throw validationError('nextFollowUpDate', '下次跟进时间不得早于跟进日期');
  }
  return nextFollowUpDate;
}

function recomputeCustomerFollowUpSummary(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
  updatedAt: string,
): void {
  const latest = ctx.db
    .prepare(
      `SELECT follow_up_at, next_follow_up_date FROM follow_ups
       WHERE account_id = ? AND customer_id = ?
       ORDER BY follow_up_at DESC, created_at DESC, id DESC
       LIMIT 1`,
    )
    .get(accountId, customerId) as unknown as
    { follow_up_at: string; next_follow_up_date: string | null } | undefined;
  ctx.db
    .prepare(
      `UPDATE customers SET last_follow_up_at = ?, next_follow_up_date = ?, updated_at = ?
       WHERE id = ? AND account_id = ?`,
    )
    .run(
      latest?.follow_up_at ?? null,
      latest?.next_follow_up_date ?? null,
      updatedAt,
      customerId,
      accountId,
    );
}

export function getFollowUp(ctx: ServiceContext, accountId: number, followUpId: number): FollowUp {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('followUpId', followUpId, '跟进记录 ID');
  return mapFollowUp(requireFollowUpRow(ctx, account, id));
}

export function listFollowUps(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
): FollowUp[] {
  const account = assertId('accountId', accountId, '账号 ID');
  const customer = assertId('customerId', customerId, '客户 ID');
  requireCustomerStatus(ctx, account, customer);
  const rows = ctx.db
    .prepare(
      `SELECT * FROM follow_ups WHERE account_id = ? AND customer_id = ?
       ORDER BY follow_up_at DESC, created_at DESC, id DESC`,
    )
    .all(account, customer) as unknown as FollowUpRow[];
  return rows.map(mapFollowUp);
}

export function createFollowUp(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
  input: FollowUpCreateInput,
): FollowUp {
  const account = assertId('accountId', accountId, '账号 ID');
  const customer = assertId('customerId', customerId, '客户 ID');
  const status = requireCustomerStatus(ctx, account, customer);
  if (status.archived_at !== null) {
    throw businessRuleError('CUSTOMER_ARCHIVED', '客户已归档，请先恢复后再编辑');
  }
  const followUpAt = validateTimestampNotAfterNow(
    'followUpAt',
    input.followUpAt,
    ctx.clock.now(),
    '跟进时间',
  );
  const method = validateEnum('method', input.method, FOLLOW_UP_METHODS, '跟进方式');
  const content = validateRequiredText('content', input.content, 2000, '跟进内容');
  const feedback =
    input.feedback === undefined
      ? ''
      : validateOptionalText('feedback', input.feedback, 500, '客户反馈/意向变化');
  const nextFollowUpDate = validateNextFollowUpDate(
    validateOptionalDateOnly('nextFollowUpDate', input.nextFollowUpDate, '下次跟进时间'),
    followUpAt,
  );
  const dealId = validateDealAssociation(ctx, account, customer, input.dealId);
  const now = ctx.clock.now().toISOString();

  const id = withTransaction(ctx.db, () => {
    const result = ctx.db
      .prepare(
        `INSERT INTO follow_ups
          (account_id, customer_id, deal_id, follow_up_at, method, content, feedback, next_follow_up_date, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        account,
        customer,
        dealId,
        followUpAt,
        method,
        content,
        feedback,
        nextFollowUpDate,
        now,
        now,
      );
    const followUpId = Number(result.lastInsertRowid);
    recomputeCustomerFollowUpSummary(ctx, account, customer, now);
    return followUpId;
  });
  return getFollowUp(ctx, account, id);
}

export function updateFollowUp(
  ctx: ServiceContext,
  accountId: number,
  followUpId: number,
  input: FollowUpUpdateInput,
): FollowUp {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('followUpId', followUpId, '跟进记录 ID');
  const existing = requireFollowUpRow(ctx, account, id);
  const customerId = Number(existing.customer_id);
  const status = requireCustomerStatus(ctx, account, customerId);
  if (status.archived_at !== null) {
    throw businessRuleError('CUSTOMER_ARCHIVED', '客户已归档，请先恢复后再编辑');
  }
  const followUpAt =
    input.followUpAt === undefined
      ? existing.follow_up_at
      : validateTimestampNotAfterNow('followUpAt', input.followUpAt, ctx.clock.now(), '跟进时间');
  const method =
    input.method === undefined
      ? existing.method
      : validateEnum('method', input.method, FOLLOW_UP_METHODS, '跟进方式');
  const content =
    input.content === undefined
      ? existing.content
      : validateRequiredText('content', input.content, 2000, '跟进内容');
  const feedback =
    input.feedback === undefined
      ? existing.feedback
      : validateOptionalText('feedback', input.feedback, 500, '客户反馈/意向变化');
  const rawNext =
    input.nextFollowUpDate === undefined
      ? existing.next_follow_up_date
      : validateOptionalDateOnly('nextFollowUpDate', input.nextFollowUpDate, '下次跟进时间');
  const nextFollowUpDate = validateNextFollowUpDate(rawNext, followUpAt);
  const dealId =
    input.dealId === undefined
      ? existing.deal_id === null
        ? null
        : Number(existing.deal_id)
      : validateDealAssociation(ctx, account, customerId, input.dealId);
  const now = ctx.clock.now().toISOString();

  withTransaction(ctx.db, () => {
    ctx.db
      .prepare(
        `UPDATE follow_ups SET
           deal_id = ?, follow_up_at = ?, method = ?, content = ?, feedback = ?, next_follow_up_date = ?, updated_at = ?
         WHERE id = ? AND account_id = ?`,
      )
      .run(dealId, followUpAt, method, content, feedback, nextFollowUpDate, now, id, account);
    recomputeCustomerFollowUpSummary(ctx, account, customerId, now);
  });
  return getFollowUp(ctx, account, id);
}

export function deleteFollowUp(ctx: ServiceContext, accountId: number, followUpId: number): void {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('followUpId', followUpId, '跟进记录 ID');
  const existing = requireFollowUpRow(ctx, account, id);
  const customerId = Number(existing.customer_id);
  const status = requireCustomerStatus(ctx, account, customerId);
  if (status.archived_at !== null) {
    throw businessRuleError('CUSTOMER_ARCHIVED', '客户已归档，请先恢复后再编辑');
  }
  const now = ctx.clock.now().toISOString();
  withTransaction(ctx.db, () => {
    ctx.db.prepare('DELETE FROM follow_ups WHERE id = ? AND account_id = ?').run(id, account);
    recomputeCustomerFollowUpSummary(ctx, account, customerId, now);
  });
}
