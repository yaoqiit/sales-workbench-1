import {
  DEAL_CUSTOMER_SORT_FIELDS,
  DEAL_LIST_SORT_FIELDS,
  LIST_SORT_ORDERS,
  type DealCustomerListItem,
  type DealCustomerListData,
  type DealCustomerListQuery,
  type DealDetailData,
  type DealListData,
  type DealListQuery,
  type DealListItem,
} from '../../shared/api';
import {
  DEAL_STATUSES,
  PAYMENT_STATUSES,
  type CustomerStage,
  type Deal,
  type DealStatus,
} from '../../shared/domain';
import { notFoundError, validationError } from '../errors';
import type { ServiceContext } from './context';
import { getCustomer } from './customers';
import { getDealDetail, getDealLedger } from './deals';
import { listPaymentViewsForDeal } from './payments';
import { listWonCustomerMetricsRows } from './stats';
import { assertId, validateDateOnly, validateEnum } from './validation';

interface DealJoinRow {
  id: number;
  account_id: number;
  customer_id: number;
  name: string;
  deal_date: string;
  amount_cents: number;
  remark: string;
  status: DealStatus;
  voided_at: string | null;
  created_at: string;
  updated_at: string;
  customer_name: string;
}

function mapDealRow(row: DealJoinRow): Deal {
  return {
    id: Number(row.id),
    accountId: Number(row.account_id),
    customerId: Number(row.customer_id),
    name: row.name,
    dealDate: row.deal_date,
    amountCents: Number(row.amount_cents),
    remark: row.remark,
    status: row.status,
    voidedAt: row.voided_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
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

function validateKeyword(value: unknown): string {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value !== 'string') {
    throw validationError('keyword', '关键词格式不正确');
  }
  return value.trim();
}

function validateBoolean(field: string, value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') {
    throw validationError(field, `${label}格式不正确`);
  }
  return value;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function compareText(a: string, b: string, direction: 1 | -1): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -direction : direction;
}

function compareNullableDate(a: string | null, b: string | null, direction: 1 | -1): number {
  if (a === b) {
    return 0;
  }
  if (a === null) {
    return 1;
  }
  if (b === null) {
    return -1;
  }
  return compareText(a, b, direction);
}

export function listDealCustomers(
  ctx: ServiceContext,
  accountId: number,
  input: DealCustomerListQuery = {},
): DealCustomerListData {
  const account = assertId('accountId', accountId, '账号 ID');
  const keyword = validateKeyword(input.keyword);
  const paymentStatus =
    input.paymentStatus === undefined
      ? null
      : validateEnum('paymentStatus', input.paymentStatus, PAYMENT_STATUSES, '回款状态');
  const hasOverdue =
    input.hasOverdue === undefined
      ? null
      : validateBoolean('hasOverdue', input.hasOverdue, '是否有逾期');
  const dealDateFrom =
    input.dealDateFrom === undefined
      ? null
      : validateDateOnly('dealDateFrom', input.dealDateFrom, '成交日期起');
  const dealDateTo =
    input.dealDateTo === undefined
      ? null
      : validateDateOnly('dealDateTo', input.dealDateTo, '成交日期止');
  if (dealDateFrom !== null && dealDateTo !== null && dealDateFrom > dealDateTo) {
    throw validationError('dealDateFrom', '成交日期起不得晚于成交日期止');
  }
  const sortBy = validateEnum(
    'sortBy',
    input.sortBy ?? 'receivableCents',
    DEAL_CUSTOMER_SORT_FIELDS,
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

  const rows = listWonCustomerMetricsRows(ctx, account);
  if (rows.length === 0) {
    return { items: [], total: 0, page, pageSize };
  }

  const lowerKeyword = keyword.toLowerCase();
  const items: DealCustomerListItem[] = [];
  for (const row of rows) {
    const metrics = row.metrics;
    const customerName = metrics.customerName;
    if (lowerKeyword !== '' && !customerName.toLowerCase().includes(lowerKeyword)) {
      continue;
    }
    const customerPaymentStatus = metrics.paymentStatus ?? 'unpaid';
    if (paymentStatus !== null && customerPaymentStatus !== paymentStatus) {
      continue;
    }
    if (hasOverdue !== null && hasOverdue !== metrics.overdueCents > 0) {
      continue;
    }
    if (
      (dealDateFrom !== null || dealDateTo !== null) &&
      !row.dealDates.some(
        (date) =>
          (dealDateFrom === null || date >= dealDateFrom) &&
          (dealDateTo === null || date <= dealDateTo),
      )
    ) {
      continue;
    }
    items.push({ ...metrics, paymentStatus: customerPaymentStatus });
  }

  const direction: 1 | -1 = sortOrder === 'asc' ? 1 : -1;
  items.sort((a, b) => {
    let result = 0;
    switch (sortBy) {
      case 'totalDealAmountCents':
        result = (a.totalDealAmountCents - b.totalDealAmountCents) * direction;
        break;
      case 'totalPaidCents':
        result = (a.totalPaidCents - b.totalPaidCents) * direction;
        break;
      case 'lastDealDate':
        result = compareNullableDate(a.lastDealDate, b.lastDealDate, direction);
        break;
      case 'receivableCents':
      default:
        result = (a.receivableCents - b.receivableCents) * direction;
        break;
    }
    return result || a.customerId - b.customerId;
  });

  const offset = (page - 1) * pageSize;
  return {
    items: items.slice(offset, offset + pageSize),
    total: items.length,
    page,
    pageSize,
  };
}

export function listDeals(
  ctx: ServiceContext,
  accountId: number,
  input: DealListQuery = {},
): DealListData {
  const account = assertId('accountId', accountId, '账号 ID');
  const customerId =
    input.customerId === undefined ? null : assertId('customerId', input.customerId, '客户 ID');
  const status =
    input.status === undefined
      ? null
      : validateEnum('status', input.status, DEAL_STATUSES, '成交单状态');
  const keyword = validateKeyword(input.keyword);
  const sortBy = validateEnum(
    'sortBy',
    input.sortBy ?? 'dealDate',
    DEAL_LIST_SORT_FIELDS,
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

  const conditions: string[] = ['d.account_id = ?'];
  const params: Array<string | number> = [account];
  if (customerId !== null) {
    conditions.push('d.customer_id = ?');
    params.push(customerId);
  }
  if (status !== null) {
    conditions.push('d.status = ?');
    params.push(status);
  }
  if (keyword !== '') {
    const pattern = `%${escapeLikePattern(keyword)}%`;
    conditions.push(`(d.name LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\')`);
    params.push(pattern, pattern);
  }
  const rows = ctx.db
    .prepare(
      `SELECT d.*, c.name AS customer_name
       FROM deals d
       JOIN customers c ON c.id = d.customer_id AND c.account_id = d.account_id
       WHERE ${conditions.join(' AND ')}`,
    )
    .all(...params) as unknown as DealJoinRow[];

  const items: DealListItem[] = rows.map((row) => {
    const deal = mapDealRow(row);
    const ledger = getDealLedger(ctx, account, deal.id);
    const lastPlan = ledger.plans[ledger.plans.length - 1];
    return {
      deal,
      customerName: row.customer_name,
      paymentStatus: ledger.status,
      totalPaidCents: ledger.totalPaidCents,
      outstandingCents: ledger.outstandingCents,
      overdueCents: ledger.overdueCents,
      expectedSettleDate: lastPlan === undefined ? null : lastPlan.dueDate,
      activePaymentCount: ledger.payments.length,
    };
  });

  const direction: 1 | -1 = sortOrder === 'asc' ? 1 : -1;
  items.sort((a, b) => {
    let result = 0;
    switch (sortBy) {
      case 'amountCents':
        result = (a.deal.amountCents - b.deal.amountCents) * direction;
        break;
      case 'outstandingCents':
        result = (a.outstandingCents - b.outstandingCents) * direction;
        break;
      case 'createdAt':
        result = compareText(a.deal.createdAt, b.deal.createdAt, direction);
        break;
      case 'dealDate':
      default:
        result = compareText(a.deal.dealDate, b.deal.dealDate, direction);
        break;
    }
    return result || a.deal.id - b.deal.id;
  });

  const offset = (page - 1) * pageSize;
  return {
    items: items.slice(offset, offset + pageSize),
    total: items.length,
    page,
    pageSize,
  };
}

export function getDealDetailView(
  ctx: ServiceContext,
  accountId: number,
  dealId: number,
): DealDetailData {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('dealId', dealId, '成交单 ID');
  const detail = getDealDetail(ctx, account, id);
  const customerRow = ctx.db
    .prepare('SELECT name, stage FROM customers WHERE id = ? AND account_id = ?')
    .get(detail.deal.customerId, account) as unknown as
    { name: string; stage: CustomerStage } | undefined;
  if (customerRow === undefined) {
    throw notFoundError('客户不存在');
  }
  const countRow = ctx.db
    .prepare(
      "SELECT COUNT(*) AS total FROM deals WHERE account_id = ? AND customer_id = ? AND status = 'active'",
    )
    .get(account, detail.deal.customerId) as unknown as { total: number };
  const payments = listPaymentViewsForDeal(ctx, account, id);
  return {
    deal: detail.deal,
    customerName: customerRow.name,
    customerStage: customerRow.stage,
    customerActiveDealCount: Number(countRow.total),
    expectedSettleDate: detail.expectedSettleDate,
    ledger: detail.ledger,
    associatedExpenseCents: detail.associatedExpenseCents,
    netContributionCents: detail.netContributionCents,
    activePaymentCount: detail.ledger.payments.length,
    payments,
  };
}

export function listCustomerDeals(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
): DealDetailData[] {
  const account = assertId('accountId', accountId, '账号 ID');
  const customer = assertId('customerId', customerId, '客户 ID');
  getCustomer(ctx, account, customer);
  const rows = ctx.db
    .prepare(
      `SELECT id FROM deals WHERE account_id = ? AND customer_id = ?
       ORDER BY deal_date DESC, id DESC`,
    )
    .all(account, customer) as unknown as Array<{ id: number }>;
  return rows.map((row) => getDealDetailView(ctx, account, Number(row.id)));
}
