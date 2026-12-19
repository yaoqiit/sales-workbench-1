import {
  formatAllocationSummary,
  getMaxEditablePaymentCents,
  getMaxRegisterablePaymentCents,
  type DealLedger,
} from '../../shared/calculations';
import {
  LIST_SORT_ORDERS,
  PAYMENT_LIST_SORT_FIELDS,
  type PaymentAllocationItem,
  type PaymentListData,
  type PaymentListQuery,
  type PaymentListItem,
} from '../../shared/api';
import {
  PAYMENT_METHODS,
  PAYMENT_RECORD_STATUSES,
  type DealStatus,
  type PaymentMethod,
  type PaymentRecord,
  type PaymentRecordStatus,
} from '../../shared/domain';
import { formatCents } from '../../shared/money';
import { businessRuleError, notFoundError, validationError } from '../errors';
import type { ServiceContext } from './context';
import { getDealById, getDealLedger } from './deals';
import {
  assertId,
  validateCents,
  validateDateOnly,
  validateEnum,
  validateNotAfterToday,
  validateOptionalText,
} from './validation';

interface PaymentRecordRow {
  id: number;
  account_id: number;
  deal_id: number;
  payment_date: string;
  amount_cents: number;
  method: PaymentMethod;
  reference_no: string;
  remark: string;
  status: PaymentRecordStatus;
  voided_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaymentCreateInput {
  dealId: number;
  paymentDate: string;
  amountCents: number;
  method: PaymentMethod;
  referenceNo?: string;
  remark?: string;
}

export interface PaymentUpdateInput {
  paymentDate?: string;
  amountCents?: number;
  method?: PaymentMethod;
  referenceNo?: string;
  remark?: string;
}

function mapPayment(row: PaymentRecordRow): PaymentRecord {
  return {
    id: Number(row.id),
    accountId: Number(row.account_id),
    dealId: Number(row.deal_id),
    paymentDate: row.payment_date,
    amountCents: Number(row.amount_cents),
    method: row.method,
    referenceNo: row.reference_no,
    remark: row.remark,
    status: row.status,
    voidedAt: row.voided_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getPaymentRow(
  ctx: ServiceContext,
  accountId: number,
  paymentId: number,
): PaymentRecordRow | undefined {
  return ctx.db
    .prepare('SELECT * FROM payment_records WHERE id = ? AND account_id = ?')
    .get(paymentId, accountId) as unknown as PaymentRecordRow | undefined;
}

function requirePaymentRow(
  ctx: ServiceContext,
  accountId: number,
  paymentId: number,
): PaymentRecordRow {
  const row = getPaymentRow(ctx, accountId, paymentId);
  if (row === undefined) {
    throw notFoundError('回款记录不存在');
  }
  return row;
}

function getActivePaymentsForDeal(
  ctx: ServiceContext,
  accountId: number,
  dealId: number,
): Array<{ id: number; amountCents: number; paymentDate: string; createdAt: string }> {
  const rows = ctx.db
    .prepare(
      `SELECT id, amount_cents, payment_date, created_at FROM payment_records
       WHERE account_id = ? AND deal_id = ? AND status = 'active'`,
    )
    .all(accountId, dealId) as unknown as Array<{
    id: number;
    amount_cents: number;
    payment_date: string;
    created_at: string;
  }>;
  return rows.map((row) => ({
    id: Number(row.id),
    amountCents: Number(row.amount_cents),
    paymentDate: row.payment_date,
    createdAt: row.created_at,
  }));
}

function throwPaymentLimit(maxAmountCents: number): never {
  throw validationError('amountCents', `当前最多可登记回款 ${formatCents(maxAmountCents)} 元`, {
    maxAmountCents,
  });
}

export function getPayment(
  ctx: ServiceContext,
  accountId: number,
  paymentId: number,
): PaymentRecord {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('paymentId', paymentId, '回款记录 ID');
  return mapPayment(requirePaymentRow(ctx, account, id));
}

export function listPaymentsByDeal(
  ctx: ServiceContext,
  accountId: number,
  dealId: number,
): PaymentRecord[] {
  const account = assertId('accountId', accountId, '账号 ID');
  const deal = assertId('dealId', dealId, '成交单 ID');
  getDealById(ctx, account, deal);
  const rows = ctx.db
    .prepare(
      `SELECT * FROM payment_records WHERE account_id = ? AND deal_id = ?
       ORDER BY payment_date DESC, created_at DESC, id DESC`,
    )
    .all(account, deal) as unknown as PaymentRecordRow[];
  return rows.map(mapPayment);
}

export function createPayment(
  ctx: ServiceContext,
  accountId: number,
  input: PaymentCreateInput,
): PaymentRecord {
  const account = assertId('accountId', accountId, '账号 ID');
  const dealId = assertId('dealId', input.dealId, '成交单 ID');
  const deal = getDealById(ctx, account, dealId);
  if (deal.status !== 'active') {
    throw businessRuleError('DEAL_VOIDED', '成交单已作废，不能登记回款');
  }
  const paymentDate = validateDateOnly('paymentDate', input.paymentDate, '回款日期');
  validateNotAfterToday('paymentDate', paymentDate, ctx.clock.today(), '回款日期');
  const amountCents = validateCents('amountCents', input.amountCents, '回款金额');
  const method = validateEnum('method', input.method, PAYMENT_METHODS, '回款方式');
  const referenceNo =
    input.referenceNo === undefined
      ? ''
      : validateOptionalText('referenceNo', input.referenceNo, 100, '流水号/凭证号');
  const remark =
    input.remark === undefined ? '' : validateOptionalText('remark', input.remark, 500, '备注');

  const activePayments = getActivePaymentsForDeal(ctx, account, dealId);
  const maxAmount = getMaxRegisterablePaymentCents(deal.amountCents, activePayments);
  if (amountCents > maxAmount) {
    throwPaymentLimit(maxAmount);
  }
  const now = ctx.clock.now().toISOString();
  const result = ctx.db
    .prepare(
      `INSERT INTO payment_records
        (account_id, deal_id, payment_date, amount_cents, method, reference_no, remark, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    )
    .run(account, dealId, paymentDate, amountCents, method, referenceNo, remark, now, now);
  return getPayment(ctx, account, Number(result.lastInsertRowid));
}

export function updatePayment(
  ctx: ServiceContext,
  accountId: number,
  paymentId: number,
  input: PaymentUpdateInput,
): PaymentRecord {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('paymentId', paymentId, '回款记录 ID');
  const existing = requirePaymentRow(ctx, account, id);
  if (existing.status !== 'active') {
    throw businessRuleError('PAYMENT_VOIDED', '已作废回款记录需恢复后才能编辑');
  }
  const deal = getDealById(ctx, account, Number(existing.deal_id));
  if (deal.status !== 'active') {
    throw businessRuleError('DEAL_VOIDED', '成交单已作废，不能编辑回款记录');
  }
  const paymentDate =
    input.paymentDate === undefined
      ? existing.payment_date
      : validateDateOnly('paymentDate', input.paymentDate, '回款日期');
  validateNotAfterToday('paymentDate', paymentDate, ctx.clock.today(), '回款日期');
  const amountCents =
    input.amountCents === undefined
      ? Number(existing.amount_cents)
      : validateCents('amountCents', input.amountCents, '回款金额');
  const method =
    input.method === undefined
      ? existing.method
      : validateEnum('method', input.method, PAYMENT_METHODS, '回款方式');
  const referenceNo =
    input.referenceNo === undefined
      ? existing.reference_no
      : validateOptionalText('referenceNo', input.referenceNo, 100, '流水号/凭证号');
  const remark =
    input.remark === undefined
      ? existing.remark
      : validateOptionalText('remark', input.remark, 500, '备注');

  const activePayments = getActivePaymentsForDeal(ctx, account, deal.id);
  const maxAmount = getMaxEditablePaymentCents(deal.amountCents, activePayments, id);
  if (amountCents > maxAmount) {
    throwPaymentLimit(maxAmount);
  }
  const now = ctx.clock.now().toISOString();
  ctx.db
    .prepare(
      `UPDATE payment_records SET
         payment_date = ?, amount_cents = ?, method = ?, reference_no = ?, remark = ?, updated_at = ?
       WHERE id = ? AND account_id = ?`,
    )
    .run(paymentDate, amountCents, method, referenceNo, remark, now, id, account);
  return getPayment(ctx, account, id);
}

export function voidPayment(
  ctx: ServiceContext,
  accountId: number,
  paymentId: number,
): PaymentRecord {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('paymentId', paymentId, '回款记录 ID');
  const existing = requirePaymentRow(ctx, account, id);
  if (existing.status !== 'active') {
    throw businessRuleError('PAYMENT_NOT_ACTIVE', '回款记录已作废');
  }
  const now = ctx.clock.now().toISOString();
  ctx.db
    .prepare(
      `UPDATE payment_records SET status = 'voided', voided_at = ?, updated_at = ?
       WHERE id = ? AND account_id = ?`,
    )
    .run(now, now, id, account);
  return getPayment(ctx, account, id);
}

export function restorePayment(
  ctx: ServiceContext,
  accountId: number,
  paymentId: number,
): PaymentRecord {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('paymentId', paymentId, '回款记录 ID');
  const existing = requirePaymentRow(ctx, account, id);
  if (existing.status !== 'voided') {
    throw businessRuleError('PAYMENT_NOT_VOIDED', '仅已作废回款记录可恢复');
  }
  const deal = getDealById(ctx, account, Number(existing.deal_id));
  if (deal.status !== 'active') {
    throw businessRuleError('DEAL_VOIDED', '成交单已作废，不能恢复回款记录');
  }
  const activePayments = getActivePaymentsForDeal(ctx, account, deal.id);
  const maxAmount = getMaxRegisterablePaymentCents(deal.amountCents, activePayments);
  const amountCents = Number(existing.amount_cents);
  if (amountCents > maxAmount) {
    throwPaymentLimit(maxAmount);
  }
  const now = ctx.clock.now().toISOString();
  ctx.db
    .prepare(
      `UPDATE payment_records SET status = 'active', voided_at = NULL, updated_at = ?
       WHERE id = ? AND account_id = ?`,
    )
    .run(now, id, account);
  return getPayment(ctx, account, id);
}

interface PaymentJoinRow extends PaymentRecordRow {
  joined_customer_id: number;
  customer_name: string;
  deal_name: string;
  deal_status: DealStatus;
  deal_amount_cents: number;
}

const PAYMENT_JOIN_SELECT = `SELECT pr.*,
       d.customer_id AS joined_customer_id,
       c.name AS customer_name,
       d.name AS deal_name,
       d.status AS deal_status,
       d.amount_cents AS deal_amount_cents
  FROM payment_records pr
  JOIN deals d ON d.id = pr.deal_id AND d.account_id = pr.account_id
  JOIN customers c ON c.id = d.customer_id AND c.account_id = d.account_id`;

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

function buildPaymentViews(
  ctx: ServiceContext,
  accountId: number,
  rows: readonly PaymentJoinRow[],
): PaymentListItem[] {
  const ledgerByDeal = new Map<number, DealLedger>();
  for (const row of rows) {
    const dealId = Number(row.deal_id);
    if (!ledgerByDeal.has(dealId)) {
      ledgerByDeal.set(dealId, getDealLedger(ctx, accountId, dealId));
    }
  }
  return rows.map((row) => {
    const id = Number(row.id);
    const dealId = Number(row.deal_id);
    const ledger = ledgerByDeal.get(dealId);
    if (ledger === undefined) {
      throw notFoundError('成交单不存在');
    }
    const amountCents = Number(row.amount_cents);
    const planById = new Map(ledger.plans.map((plan) => [plan.planId, plan]));
    let allocations: PaymentAllocationItem[] = [];
    let unallocatedCents = 0;
    if (row.status === 'active') {
      const allocated = ledger.payments.find((payment) => payment.paymentId === id);
      if (allocated !== undefined) {
        allocations = allocated.allocations.map((item) => ({
          planId: item.planId,
          planIndex: item.planIndex,
          planDisplayName: planById.get(item.planId)?.displayName ?? `第 ${item.planIndex} 期`,
          amountCents: item.amountCents,
        }));
        unallocatedCents = allocated.unallocatedCents;
      } else {
        unallocatedCents = amountCents;
      }
    }
    const activePaymentAmounts = ledger.payments.map((payment) => ({
      id: payment.paymentId,
      amountCents: payment.amountCents,
    }));
    const editableMaxAmountCents =
      row.status === 'active'
        ? getMaxEditablePaymentCents(ledger.dealAmountCents, activePaymentAmounts, id)
        : ledger.outstandingCents;
    return {
      ...mapPayment(row),
      customerId: Number(row.joined_customer_id),
      customerName: row.customer_name,
      dealName: row.deal_name,
      dealStatus: row.deal_status,
      dealAmountCents: Number(row.deal_amount_cents),
      dealOutstandingCents: ledger.outstandingCents,
      editableMaxAmountCents,
      allocations,
      unallocatedCents,
      allocationSummary: row.status === 'active' ? formatAllocationSummary(allocations) : '',
    };
  });
}

export function getPaymentView(
  ctx: ServiceContext,
  accountId: number,
  paymentId: number,
): PaymentListItem {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('paymentId', paymentId, '回款记录 ID');
  const row = ctx.db
    .prepare(`${PAYMENT_JOIN_SELECT} WHERE pr.id = ? AND pr.account_id = ?`)
    .get(id, account) as unknown as PaymentJoinRow | undefined;
  if (row === undefined) {
    throw notFoundError('回款记录不存在');
  }
  const item = buildPaymentViews(ctx, account, [row])[0];
  if (item === undefined) {
    throw notFoundError('回款记录不存在');
  }
  return item;
}

/** 成交单详情/客户详情的“成交与回款”页签：返回该成交单全部回款（含已作废）及冲抵明细 */
export function listPaymentViewsForDeal(
  ctx: ServiceContext,
  accountId: number,
  dealId: number,
): PaymentListItem[] {
  const account = assertId('accountId', accountId, '账号 ID');
  const deal = assertId('dealId', dealId, '成交单 ID');
  getDealById(ctx, account, deal);
  const rows = ctx.db
    .prepare(
      `${PAYMENT_JOIN_SELECT}
       WHERE pr.account_id = ? AND pr.deal_id = ?
       ORDER BY pr.payment_date DESC, pr.created_at DESC, pr.id DESC`,
    )
    .all(account, deal) as unknown as PaymentJoinRow[];
  return buildPaymentViews(ctx, account, rows);
}

export function listPayments(
  ctx: ServiceContext,
  accountId: number,
  input: PaymentListQuery = {},
): PaymentListData {
  const account = assertId('accountId', accountId, '账号 ID');
  const dateFrom =
    input.dateFrom === undefined
      ? null
      : validateDateOnly('dateFrom', input.dateFrom, '回款日期起');
  const dateTo =
    input.dateTo === undefined ? null : validateDateOnly('dateTo', input.dateTo, '回款日期止');
  if (dateFrom !== null && dateTo !== null && dateFrom > dateTo) {
    throw validationError('dateFrom', '回款日期起不得晚于回款日期止');
  }
  const customerId =
    input.customerId === undefined ? null : assertId('customerId', input.customerId, '客户 ID');
  const dealId = input.dealId === undefined ? null : assertId('dealId', input.dealId, '成交单 ID');
  const method =
    input.method === undefined
      ? null
      : validateEnum('method', input.method, PAYMENT_METHODS, '回款方式');
  const status = validateEnum(
    'status',
    input.status ?? 'active',
    PAYMENT_RECORD_STATUSES,
    '回款记录状态',
  );
  const sortBy = validateEnum(
    'sortBy',
    input.sortBy ?? 'paymentDate',
    PAYMENT_LIST_SORT_FIELDS,
    '排序字段',
  );
  const sortOrder = validateEnum(
    'sortOrder',
    input.sortOrder ?? 'desc',
    LIST_SORT_ORDERS,
    '排序方向',
  );
  const page = resolvePositiveInteger('page', input.page, 1, '页码');
  const pageSize = resolvePositiveInteger('pageSize', input.pageSize, 20, '每页条数');
  if (pageSize > 100) {
    throw validationError('pageSize', '每页条数不能超过 100');
  }

  const conditions: string[] = ['pr.account_id = ?', 'pr.status = ?'];
  const params: Array<string | number> = [account, status];
  if (dateFrom !== null) {
    conditions.push('pr.payment_date >= ?');
    params.push(dateFrom);
  }
  if (dateTo !== null) {
    conditions.push('pr.payment_date <= ?');
    params.push(dateTo);
  }
  if (customerId !== null) {
    conditions.push('d.customer_id = ?');
    params.push(customerId);
  }
  if (dealId !== null) {
    conditions.push('pr.deal_id = ?');
    params.push(dealId);
  }
  if (method !== null) {
    conditions.push('pr.method = ?');
    params.push(method);
  }
  const whereClause = conditions.join(' AND ');
  const totalRow = ctx.db
    .prepare(
      `SELECT COUNT(*) AS total
       FROM payment_records pr
       JOIN deals d ON d.id = pr.deal_id AND d.account_id = pr.account_id
       WHERE ${whereClause}`,
    )
    .get(...params) as unknown as { total: number };
  const total = Number(totalRow.total);

  const direction = sortOrder === 'asc' ? 'ASC' : 'DESC';
  let orderBy: string;
  switch (sortBy) {
    case 'amountCents':
      orderBy = `pr.amount_cents ${direction}, pr.payment_date DESC, pr.created_at DESC, pr.id DESC`;
      break;
    case 'createdAt':
      orderBy = `pr.created_at ${direction}, pr.id ${direction}`;
      break;
    case 'paymentDate':
    default:
      orderBy = `pr.payment_date ${direction}, pr.created_at ${direction}, pr.id ${direction}`;
      break;
  }
  const offset = (page - 1) * pageSize;
  const rows = ctx.db
    .prepare(`${PAYMENT_JOIN_SELECT} WHERE ${whereClause} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
    .all(...params, pageSize, offset) as unknown as PaymentJoinRow[];
  return {
    items: buildPaymentViews(ctx, account, rows),
    total,
    page,
    pageSize,
  };
}
