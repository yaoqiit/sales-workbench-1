import {
  EXPENSE_CATEGORIES,
  EXPENSE_PAYERS,
  EXPENSE_STATUSES,
  REIMBURSEMENT_STATUSES,
  type Expense,
  type ExpenseCategory,
  type ExpensePayer,
  type ExpenseStatus,
  type ReimbursementStatus,
} from '../../shared/domain';
import type {
  ExpenseAttributionFilter,
  ExpenseListData,
  ExpenseListQuery,
  ExpenseListItem,
} from '../../shared/api';
import { businessRuleError, notFoundError, validationError } from '../errors';
import type { ServiceContext } from './context';
import {
  assertId,
  validateCents,
  validateDateOnly,
  validateEnum,
  validateNotAfterToday,
  validateOptionalText,
  validateRequiredText,
} from './validation';

interface ExpenseRow {
  id: number;
  account_id: number;
  customer_id: number | null;
  deal_id: number | null;
  expense_date: string;
  category: ExpenseCategory;
  amount_cents: number;
  description: string;
  payer: ExpensePayer;
  reimbursement_status: ReimbursementStatus;
  merchant: string;
  remark: string;
  status: ExpenseStatus;
  voided_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExpenseCreateInput {
  expenseDate: string;
  category: ExpenseCategory;
  amountCents: number;
  description: string;
  customerId?: number | null;
  dealId?: number | null;
  payer?: ExpensePayer;
  reimbursementStatus?: ReimbursementStatus;
  merchant?: string;
  remark?: string;
}

export interface ExpenseUpdateInput {
  expenseDate?: string;
  category?: ExpenseCategory;
  amountCents?: number;
  description?: string;
  customerId?: number | null;
  dealId?: number | null;
  payer?: ExpensePayer;
  reimbursementStatus?: ReimbursementStatus;
  merchant?: string;
  remark?: string;
}

function mapExpense(row: ExpenseRow): Expense {
  return {
    id: Number(row.id),
    accountId: Number(row.account_id),
    customerId: row.customer_id === null ? null : Number(row.customer_id),
    dealId: row.deal_id === null ? null : Number(row.deal_id),
    expenseDate: row.expense_date,
    category: row.category,
    amountCents: Number(row.amount_cents),
    description: row.description,
    payer: row.payer,
    reimbursementStatus: row.reimbursement_status,
    merchant: row.merchant,
    remark: row.remark,
    status: row.status,
    voidedAt: row.voided_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getExpenseRow(
  ctx: ServiceContext,
  accountId: number,
  expenseId: number,
): ExpenseRow | undefined {
  return ctx.db
    .prepare('SELECT * FROM expenses WHERE id = ? AND account_id = ?')
    .get(expenseId, accountId) as unknown as ExpenseRow | undefined;
}

function requireExpenseRow(ctx: ServiceContext, accountId: number, expenseId: number): ExpenseRow {
  const row = getExpenseRow(ctx, accountId, expenseId);
  if (row === undefined) {
    throw notFoundError('费用记录不存在');
  }
  return row;
}

function resolveReimbursementStatus(payer: ExpensePayer, requested: unknown): ReimbursementStatus {
  if (payer === 'personal_advance') {
    if (requested === undefined || requested === null) {
      return 'pending';
    }
    const status = validateEnum(
      'reimbursementStatus',
      requested,
      REIMBURSEMENT_STATUSES,
      '报销状态',
    );
    if (status === 'not_required') {
      throw validationError('reimbursementStatus', '个人垫付时报销状态只能为待报销或已报销');
    }
    return status;
  }
  if (requested === undefined || requested === null) {
    return 'not_required';
  }
  if (requested !== 'not_required') {
    throw validationError('reimbursementStatus', '个人自费或公司直付时报销状态固定为无需报销');
  }
  return 'not_required';
}

function resolveExpenseLinks(
  ctx: ServiceContext,
  accountId: number,
  customerIdInput: number | null,
  dealIdInput: number | null,
): { customerId: number | null; dealId: number | null } {
  let customerId =
    customerIdInput === null ? null : assertId('customerId', customerIdInput, '客户 ID');
  const dealId = dealIdInput === null ? null : assertId('dealId', dealIdInput, '成交单 ID');

  if (dealId !== null) {
    const dealRow = ctx.db
      .prepare('SELECT customer_id, status FROM deals WHERE id = ? AND account_id = ?')
      .get(dealId, accountId) as unknown as { customer_id: number; status: string } | undefined;
    if (dealRow === undefined) {
      throw notFoundError('成交单不存在');
    }
    if (dealRow.status !== 'active') {
      throw validationError('dealId', '只能关联生效成交单');
    }
    if (customerId === null) {
      customerId = Number(dealRow.customer_id);
    } else if (customerId !== Number(dealRow.customer_id)) {
      throw validationError('dealId', '关联成交单必须属于所选客户');
    }
  }

  if (customerId !== null) {
    const customerRow = ctx.db
      .prepare('SELECT archived_at FROM customers WHERE id = ? AND account_id = ?')
      .get(customerId, accountId) as unknown as { archived_at: string | null } | undefined;
    if (customerRow === undefined) {
      throw notFoundError('客户不存在');
    }
    if (customerRow.archived_at !== null) {
      throw businessRuleError('CUSTOMER_ARCHIVED', '客户已归档，不能关联费用');
    }
  }
  return { customerId, dealId };
}

export function getExpense(ctx: ServiceContext, accountId: number, expenseId: number): Expense {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('expenseId', expenseId, '费用记录 ID');
  return mapExpense(requireExpenseRow(ctx, account, id));
}

export function listPendingReimbursements(ctx: ServiceContext, accountId: number): Expense[] {
  const account = assertId('accountId', accountId, '账号 ID');
  const rows = ctx.db
    .prepare(
      `SELECT * FROM expenses
       WHERE account_id = ? AND status = 'active'
         AND payer = 'personal_advance' AND reimbursement_status = 'pending'
       ORDER BY expense_date DESC, created_at DESC, id DESC`,
    )
    .all(account) as unknown as ExpenseRow[];
  return rows.map(mapExpense);
}

export function createExpense(
  ctx: ServiceContext,
  accountId: number,
  input: ExpenseCreateInput,
): Expense {
  const account = assertId('accountId', accountId, '账号 ID');
  const expenseDate = validateDateOnly('expenseDate', input.expenseDate, '费用日期');
  validateNotAfterToday('expenseDate', expenseDate, ctx.clock.today(), '费用日期');
  const category = validateEnum('category', input.category, EXPENSE_CATEGORIES, '费用类别');
  const amountCents = validateCents('amountCents', input.amountCents, '费用金额');
  const description = validateRequiredText('description', input.description, 200, '费用说明');
  const payer = validateEnum('payer', input.payer ?? 'personal_advance', EXPENSE_PAYERS, '支付方');
  const reimbursementStatus = resolveReimbursementStatus(payer, input.reimbursementStatus);
  const merchant =
    input.merchant === undefined
      ? ''
      : validateOptionalText('merchant', input.merchant, 100, '商家/收款方');
  const remark =
    input.remark === undefined ? '' : validateOptionalText('remark', input.remark, 500, '备注');
  const { customerId, dealId } = resolveExpenseLinks(
    ctx,
    account,
    input.customerId ?? null,
    input.dealId ?? null,
  );
  const now = ctx.clock.now().toISOString();
  const result = ctx.db
    .prepare(
      `INSERT INTO expenses
        (account_id, customer_id, deal_id, expense_date, category, amount_cents, description,
         payer, reimbursement_status, merchant, remark, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    )
    .run(
      account,
      customerId,
      dealId,
      expenseDate,
      category,
      amountCents,
      description,
      payer,
      reimbursementStatus,
      merchant,
      remark,
      now,
      now,
    );
  return getExpense(ctx, account, Number(result.lastInsertRowid));
}

export function updateExpense(
  ctx: ServiceContext,
  accountId: number,
  expenseId: number,
  input: ExpenseUpdateInput,
): Expense {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('expenseId', expenseId, '费用记录 ID');
  const existing = requireExpenseRow(ctx, account, id);
  if (existing.status !== 'active') {
    throw businessRuleError('EXPENSE_VOIDED', '已作废费用记录需恢复后才能编辑');
  }

  const expenseDate =
    input.expenseDate === undefined
      ? existing.expense_date
      : validateDateOnly('expenseDate', input.expenseDate, '费用日期');
  validateNotAfterToday('expenseDate', expenseDate, ctx.clock.today(), '费用日期');
  const category =
    input.category === undefined
      ? existing.category
      : validateEnum('category', input.category, EXPENSE_CATEGORIES, '费用类别');
  const amountCents =
    input.amountCents === undefined
      ? Number(existing.amount_cents)
      : validateCents('amountCents', input.amountCents, '费用金额');
  const description =
    input.description === undefined
      ? existing.description
      : validateRequiredText('description', input.description, 200, '费用说明');
  const payer =
    input.payer === undefined
      ? existing.payer
      : validateEnum('payer', input.payer, EXPENSE_PAYERS, '支付方');
  let reimbursementStatus: ReimbursementStatus;
  if (input.reimbursementStatus !== undefined) {
    reimbursementStatus = resolveReimbursementStatus(payer, input.reimbursementStatus);
  } else if (payer !== existing.payer) {
    reimbursementStatus = resolveReimbursementStatus(payer, undefined);
  } else {
    reimbursementStatus = existing.reimbursement_status;
  }
  const merchant =
    input.merchant === undefined
      ? existing.merchant
      : validateOptionalText('merchant', input.merchant, 100, '商家/收款方');
  const remark =
    input.remark === undefined
      ? existing.remark
      : validateOptionalText('remark', input.remark, 500, '备注');

  const customerProvided = input.customerId !== undefined;
  const dealProvided = input.dealId !== undefined;
  let nextCustomerId: number | null = customerProvided
    ? (input.customerId ?? null)
    : existing.customer_id;
  let nextDealId: number | null = dealProvided ? (input.dealId ?? null) : existing.deal_id;
  if (customerProvided && !dealProvided && nextDealId !== null) {
    if (nextCustomerId === null) {
      nextDealId = null;
    } else {
      const candidateId = assertId('customerId', nextCustomerId, '客户 ID');
      const dealRow = ctx.db
        .prepare('SELECT customer_id FROM deals WHERE id = ? AND account_id = ?')
        .get(nextDealId, account) as unknown as { customer_id: number } | undefined;
      if (dealRow === undefined || Number(dealRow.customer_id) !== candidateId) {
        nextDealId = null;
      }
    }
  }
  const links = resolveExpenseLinks(ctx, account, nextCustomerId, nextDealId);
  nextCustomerId = links.customerId;
  nextDealId = links.dealId;
  const now = ctx.clock.now().toISOString();

  ctx.db
    .prepare(
      `UPDATE expenses SET
         customer_id = ?, deal_id = ?, expense_date = ?, category = ?, amount_cents = ?,
         description = ?, payer = ?, reimbursement_status = ?, merchant = ?, remark = ?, updated_at = ?
       WHERE id = ? AND account_id = ?`,
    )
    .run(
      nextCustomerId,
      nextDealId,
      expenseDate,
      category,
      amountCents,
      description,
      payer,
      reimbursementStatus,
      merchant,
      remark,
      now,
      id,
      account,
    );
  return getExpense(ctx, account, id);
}

export function voidExpense(ctx: ServiceContext, accountId: number, expenseId: number): Expense {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('expenseId', expenseId, '费用记录 ID');
  const existing = requireExpenseRow(ctx, account, id);
  if (existing.status !== 'active') {
    throw businessRuleError('EXPENSE_NOT_ACTIVE', '费用记录已作废');
  }
  const now = ctx.clock.now().toISOString();
  ctx.db
    .prepare(
      `UPDATE expenses SET status = 'voided', voided_at = ?, updated_at = ?
       WHERE id = ? AND account_id = ?`,
    )
    .run(now, now, id, account);
  return getExpense(ctx, account, id);
}

export function restoreExpense(ctx: ServiceContext, accountId: number, expenseId: number): Expense {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('expenseId', expenseId, '费用记录 ID');
  const existing = requireExpenseRow(ctx, account, id);
  if (existing.status !== 'voided') {
    throw businessRuleError('EXPENSE_NOT_VOIDED', '仅已作废费用记录可恢复');
  }
  if (existing.customer_id !== null) {
    const customerRow = ctx.db
      .prepare('SELECT archived_at FROM customers WHERE id = ? AND account_id = ?')
      .get(Number(existing.customer_id), account) as unknown as
      { archived_at: string | null } | undefined;
    if (customerRow === undefined) {
      throw notFoundError('客户不存在');
    }
    if (customerRow.archived_at !== null) {
      throw businessRuleError('CUSTOMER_ARCHIVED', '客户已归档，不能恢复关联该客户的费用');
    }
  }
  if (existing.deal_id !== null) {
    const dealRow = ctx.db
      .prepare('SELECT status FROM deals WHERE id = ? AND account_id = ?')
      .get(Number(existing.deal_id), account) as unknown as { status: string } | undefined;
    if (dealRow === undefined) {
      throw notFoundError('成交单不存在');
    }
    if (dealRow.status !== 'active') {
      throw businessRuleError('DEAL_VOIDED', '成交单已作废，不能恢复关联该成交单的费用');
    }
  }
  const now = ctx.clock.now().toISOString();
  ctx.db
    .prepare(
      `UPDATE expenses SET status = 'active', voided_at = NULL, updated_at = ?
       WHERE id = ? AND account_id = ?`,
    )
    .run(now, id, account);
  return getExpense(ctx, account, id);
}

const EXPENSE_ATTRIBUTION_FILTERS = ['all', 'attributed', 'unattributed'] as const;
const EXPENSE_SORT_FIELDS = ['expenseDate', 'amountCents', 'createdAt'] as const;
const EXPENSE_SORT_ORDERS = ['asc', 'desc'] as const;

interface ExpenseViewRow extends ExpenseRow {
  customer_name: string | null;
  deal_name: string | null;
}

const EXPENSE_FROM_SQL = `FROM expenses e
  LEFT JOIN customers c ON c.id = e.customer_id AND c.account_id = e.account_id
  LEFT JOIN deals d ON d.id = e.deal_id AND d.account_id = e.account_id`;

interface NormalizedExpenseListQuery {
  dateFrom?: string;
  dateTo?: string;
  category?: ExpenseCategory;
  customerId?: number;
  dealId?: number;
  payer?: ExpensePayer;
  reimbursementStatus?: ReimbursementStatus;
  attribution?: ExpenseAttributionFilter;
  status: ExpenseStatus;
  keyword: string;
  sortBy: (typeof EXPENSE_SORT_FIELDS)[number];
  sortOrder: (typeof EXPENSE_SORT_ORDERS)[number];
  page: number;
  pageSize: number;
}

function mapExpenseListItem(row: ExpenseViewRow): ExpenseListItem {
  return {
    ...mapExpense(row),
    customerName: row.customer_name,
    dealName: row.deal_name,
  };
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function normalizeExpenseListQuery(query: ExpenseListQuery): NormalizedExpenseListQuery {
  const dateFrom =
    query.dateFrom === undefined
      ? undefined
      : validateDateOnly('dateFrom', query.dateFrom, '开始日期');
  const dateTo =
    query.dateTo === undefined
      ? undefined
      : validateDateOnly('dateTo', query.dateTo, '结束日期');
  if (dateFrom !== undefined && dateTo !== undefined && dateFrom > dateTo) {
    throw validationError('dateTo', '结束日期不能早于开始日期');
  }
  const category =
    query.category === undefined
      ? undefined
      : validateEnum('category', query.category, EXPENSE_CATEGORIES, '费用类别');
  const customerId =
    query.customerId === undefined
      ? undefined
      : assertId('customerId', query.customerId, '客户 ID');
  const dealId =
    query.dealId === undefined ? undefined : assertId('dealId', query.dealId, '成交单 ID');
  const payer =
    query.payer === undefined
      ? undefined
      : validateEnum('payer', query.payer, EXPENSE_PAYERS, '支付方');
  const reimbursementStatus =
    query.reimbursementStatus === undefined
      ? undefined
      : validateEnum(
          'reimbursementStatus',
          query.reimbursementStatus,
          REIMBURSEMENT_STATUSES,
          '报销状态',
        );
  const attribution =
    query.attribution === undefined
      ? undefined
      : validateEnum('attribution', query.attribution, EXPENSE_ATTRIBUTION_FILTERS, '归属筛选');
  const status =
    query.status === undefined
      ? 'active'
      : validateEnum('status', query.status, EXPENSE_STATUSES, '状态');
  const keyword = validateOptionalText('keyword', query.keyword, 100, '关键词');
  const sortBy =
    query.sortBy === undefined
      ? 'expenseDate'
      : validateEnum('sortBy', query.sortBy, EXPENSE_SORT_FIELDS, '排序字段');
  const sortOrder =
    query.sortOrder === undefined
      ? 'desc'
      : validateEnum('sortOrder', query.sortOrder, EXPENSE_SORT_ORDERS, '排序方向');
  const page = query.page === undefined ? 1 : query.page;
  if (!Number.isSafeInteger(page) || page < 1) {
    throw validationError('page', '页码不合法');
  }
  const pageSize = query.pageSize === undefined ? 20 : query.pageSize;
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw validationError('pageSize', '每页条数必须为 1-100 的整数');
  }
  return {
    dateFrom,
    dateTo,
    category,
    customerId,
    dealId,
    payer,
    reimbursementStatus,
    attribution,
    status,
    keyword,
    sortBy,
    sortOrder,
    page,
    pageSize,
  };
}

function buildExpenseWhere(
  accountId: number,
  filters: NormalizedExpenseListQuery,
  mode: 'list' | 'summary',
): { whereSql: string; params: Array<string | number> } {
  const clauses = ['e.account_id = ?'];
  const params: Array<string | number> = [accountId];
  if (filters.dateFrom !== undefined) {
    clauses.push('e.expense_date >= ?');
    params.push(filters.dateFrom);
  }
  if (filters.dateTo !== undefined) {
    clauses.push('e.expense_date <= ?');
    params.push(filters.dateTo);
  }
  if (filters.category !== undefined) {
    clauses.push('e.category = ?');
    params.push(filters.category);
  }
  if (filters.customerId !== undefined) {
    clauses.push('e.customer_id = ?');
    params.push(filters.customerId);
  }
  if (filters.dealId !== undefined) {
    clauses.push('e.deal_id = ?');
    params.push(filters.dealId);
  }
  if (filters.payer !== undefined) {
    clauses.push('e.payer = ?');
    params.push(filters.payer);
  }
  if (filters.reimbursementStatus !== undefined) {
    clauses.push('e.reimbursement_status = ?');
    params.push(filters.reimbursementStatus);
  }
  if (filters.attribution === 'attributed') {
    clauses.push('e.customer_id IS NOT NULL');
  } else if (filters.attribution === 'unattributed') {
    clauses.push('e.customer_id IS NULL');
  }
  if (filters.keyword !== '') {
    const pattern = `%${escapeLikePattern(filters.keyword)}%`;
    clauses.push(
      "(e.description LIKE ? ESCAPE '\\' OR e.merchant LIKE ? ESCAPE '\\' OR e.remark LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR d.name LIKE ? ESCAPE '\\')",
    );
    params.push(pattern, pattern, pattern, pattern, pattern);
  }
  if (mode === 'summary') {
    clauses.push("e.status = 'active'");
  } else {
    clauses.push('e.status = ?');
    params.push(filters.status);
  }
  return { whereSql: clauses.join(' AND '), params };
}

export function getExpenseView(
  ctx: ServiceContext,
  accountId: number,
  expenseId: number,
): ExpenseListItem {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('expenseId', expenseId, '费用记录 ID');
  const row = ctx.db
    .prepare(
      `SELECT e.*, c.name AS customer_name, d.name AS deal_name
       ${EXPENSE_FROM_SQL}
       WHERE e.id = ? AND e.account_id = ?`,
    )
    .get(id, account) as unknown as ExpenseViewRow | undefined;
  if (row === undefined) {
    throw notFoundError('费用记录不存在');
  }
  return mapExpenseListItem(row);
}

export function listPendingReimbursementViews(
  ctx: ServiceContext,
  accountId: number,
): ExpenseListItem[] {
  const account = assertId('accountId', accountId, '账号 ID');
  const rows = ctx.db
    .prepare(
      `SELECT e.*, c.name AS customer_name, d.name AS deal_name
       ${EXPENSE_FROM_SQL}
       WHERE e.account_id = ? AND e.status = 'active'
         AND e.payer = 'personal_advance' AND e.reimbursement_status = 'pending'
       ORDER BY e.expense_date DESC, e.created_at DESC, e.id DESC`,
    )
    .all(account) as unknown as ExpenseViewRow[];
  return rows.map(mapExpenseListItem);
}

export function listExpenseViews(
  ctx: ServiceContext,
  accountId: number,
  query: ExpenseListQuery = {},
): ExpenseListData {
  const account = assertId('accountId', accountId, '账号 ID');
  const filters = normalizeExpenseListQuery(query);
  const listWhere = buildExpenseWhere(account, filters, 'list');
  const sortColumn =
    filters.sortBy === 'expenseDate'
      ? 'e.expense_date'
      : filters.sortBy === 'amountCents'
        ? 'e.amount_cents'
        : 'e.created_at';
  const direction = filters.sortOrder === 'asc' ? 'ASC' : 'DESC';
  const offset = (filters.page - 1) * filters.pageSize;

  const rows = ctx.db
    .prepare(
      `SELECT e.*, c.name AS customer_name, d.name AS deal_name
       ${EXPENSE_FROM_SQL}
       WHERE ${listWhere.whereSql}
       ORDER BY ${sortColumn} ${direction}, e.id ${direction}
       LIMIT ? OFFSET ?`,
    )
    .all(...listWhere.params, filters.pageSize, offset) as unknown as ExpenseViewRow[];

  const totalRow = ctx.db
    .prepare(`SELECT COUNT(*) AS total ${EXPENSE_FROM_SQL} WHERE ${listWhere.whereSql}`)
    .get(...listWhere.params) as unknown as { total: number };

  const summaryWhere = buildExpenseWhere(account, filters, 'summary');
  const summaryRow = ctx.db
    .prepare(
      `SELECT
         COUNT(*) AS total_count,
         COALESCE(SUM(e.amount_cents), 0) AS total_cents,
         COALESCE(SUM(CASE WHEN e.customer_id IS NOT NULL THEN e.amount_cents ELSE 0 END), 0) AS attributed_cents,
         COALESCE(SUM(CASE WHEN e.customer_id IS NULL THEN e.amount_cents ELSE 0 END), 0) AS unattributed_cents,
         COALESCE(SUM(CASE WHEN e.payer = 'personal_advance' AND e.reimbursement_status = 'pending' THEN e.amount_cents ELSE 0 END), 0) AS pending_cents
       ${EXPENSE_FROM_SQL}
       WHERE ${summaryWhere.whereSql}`,
    )
    .get(...summaryWhere.params) as unknown as {
    total_count: number;
    total_cents: number;
    attributed_cents: number;
    unattributed_cents: number;
    pending_cents: number;
  };

  return {
    items: rows.map(mapExpenseListItem),
    total: Number(totalRow.total),
    page: filters.page,
    pageSize: filters.pageSize,
    summary: {
      totalCents: Number(summaryRow.total_cents),
      attributedCents: Number(summaryRow.attributed_cents),
      unattributedCents: Number(summaryRow.unattributed_cents),
      pendingReimbursementCents: Number(summaryRow.pending_cents),
      totalCount: Number(summaryRow.total_count),
    },
  };
}
