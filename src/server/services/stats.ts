import {
  computeCustomerPaymentStatus,
  computeNetContributionCents,
  isDateOnlyInMonth,
  isTimestampInMonth,
  type DealLedger,
} from '../../shared/calculations';
import {
  CONTRIBUTION_PERIODS,
  type ContributionPeriod,
  type CustomerContributionRankingData,
  type CustomerContributionRankingItem,
  type CustomerMetrics,
  type CustomerStageDistributionData,
  type ExpenseCategoryBreakdownData,
  type MonthlyOverviewData,
  type PaymentDueBucketData,
  type PaymentDueSummaryData,
  type StatsReportData,
} from '../../shared/api';
import { addDays } from '../../shared/date';
import {
  CUSTOMER_STAGES,
  EXPENSE_CATEGORIES,
  type CustomerStage,
  type DealStatus,
  type ExpenseCategory,
} from '../../shared/domain';
import { sumCents } from '../../shared/money';
import { notFoundError, validationError } from '../errors';
import type { ServiceContext } from './context';
import { buildPaymentPlanReminders, type PaymentPlanReminderItem } from './dashboard';
import { loadActiveDealLedgerBundles, type ActiveDealLedgerBundle } from './dealLedger';
import { getDealDetail } from './deals';
import { assertId, validateEnum } from './validation';

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export type MonthlyOverview = MonthlyOverviewData;
export type CustomerCumulativeMetrics = CustomerMetrics;

export interface DealCumulativeMetrics {
  dealId: number;
  customerId: number;
  dealStatus: DealStatus;
  ledger: DealLedger;
  associatedExpenseCents: number;
  netContributionCents: number;
}

interface ActiveExpenseRow {
  customerId: number | null;
  dealId: number | null;
  expenseDate: string;
  category: ExpenseCategory;
  amountCents: number;
}

interface CustomerMetricContext {
  bundlesByCustomer: Map<number, ActiveDealLedgerBundle[]>;
  customerNames: Map<number, string>;
  dealCustomerMap: Map<number, number>;
  activeExpenses: ActiveExpenseRow[];
  expenseByCustomer: Map<number, number>;
}

export interface WonCustomerMetricsRow {
  metrics: CustomerMetrics;
  dealDates: string[];
}

export interface CustomerContributionRankingOptions {
  period?: ContributionPeriod;
  month?: string;
}

export interface StatsReportOptions {
  month?: string;
  period?: ContributionPeriod;
}

export function validateMonth(month: unknown): string {
  if (typeof month !== 'string' || !MONTH_PATTERN.test(month)) {
    throw validationError('month', '月份格式不正确（应为 YYYY-MM）');
  }
  return month;
}

function loadActiveExpenses(ctx: ServiceContext, account: number): ActiveExpenseRow[] {
  const rows = ctx.db
    .prepare(
      `SELECT customer_id, deal_id, expense_date, category, amount_cents
       FROM expenses WHERE account_id = ? AND status = 'active'`,
    )
    .all(account) as unknown as Array<{
    customer_id: number | null;
    deal_id: number | null;
    expense_date: string;
    category: ExpenseCategory;
    amount_cents: number;
  }>;
  return rows.map((row) => ({
    customerId: row.customer_id === null ? null : Number(row.customer_id),
    dealId: row.deal_id === null ? null : Number(row.deal_id),
    expenseDate: row.expense_date,
    category: row.category,
    amountCents: Number(row.amount_cents),
  }));
}

function loadDealCustomerMap(ctx: ServiceContext, account: number): Map<number, number> {
  const rows = ctx.db
    .prepare('SELECT id, customer_id FROM deals WHERE account_id = ?')
    .all(account) as unknown as Array<{ id: number; customer_id: number }>;
  const map = new Map<number, number>();
  for (const row of rows) {
    map.set(Number(row.id), Number(row.customer_id));
  }
  return map;
}

function resolveExpenseCustomerId(
  expense: ActiveExpenseRow,
  dealCustomerMap: Map<number, number>,
): number | undefined {
  if (expense.customerId !== null) {
    return expense.customerId;
  }
  if (expense.dealId !== null) {
    return dealCustomerMap.get(expense.dealId);
  }
  return undefined;
}

function loadCustomerMetricContext(ctx: ServiceContext, account: number): CustomerMetricContext {
  const bundles = loadActiveDealLedgerBundles(ctx, account);
  const bundlesByCustomer = new Map<number, ActiveDealLedgerBundle[]>();
  for (const bundle of bundles) {
    const list = bundlesByCustomer.get(bundle.customerId);
    if (list === undefined) {
      bundlesByCustomer.set(bundle.customerId, [bundle]);
    } else {
      list.push(bundle);
    }
  }

  const customerRows = ctx.db
    .prepare('SELECT id, name FROM customers WHERE account_id = ?')
    .all(account) as unknown as Array<{ id: number; name: string }>;
  const customerNames = new Map<number, string>();
  for (const row of customerRows) {
    customerNames.set(Number(row.id), row.name);
  }

  const dealCustomerMap = loadDealCustomerMap(ctx, account);
  const activeExpenses = loadActiveExpenses(ctx, account);
  const expenseByCustomer = new Map<number, number>();
  for (const expense of activeExpenses) {
    const customerId = resolveExpenseCustomerId(expense, dealCustomerMap);
    if (customerId === undefined) {
      continue;
    }
    expenseByCustomer.set(
      customerId,
      (expenseByCustomer.get(customerId) ?? 0) + expense.amountCents,
    );
  }

  return { bundlesByCustomer, customerNames, dealCustomerMap, activeExpenses, expenseByCustomer };
}

function buildCustomerMetrics(
  customerId: number,
  customerName: string,
  bundles: readonly ActiveDealLedgerBundle[],
  associatedExpenseCents: number,
): CustomerMetrics {
  const totalDealAmountCents = sumCents(bundles.map((bundle) => bundle.ledger.dealAmountCents));
  const totalPaidCents = sumCents(bundles.map((bundle) => bundle.ledger.totalPaidCents));
  const receivableCents = sumCents(bundles.map((bundle) => bundle.ledger.outstandingCents));
  const overdueCents = sumCents(bundles.map((bundle) => bundle.ledger.overdueCents));
  const paymentStatus = computeCustomerPaymentStatus(bundles.map((bundle) => bundle.ledger));

  let lastDealDate: string | null = null;
  let lastPaymentDate: string | null = null;
  let nextDueDate: string | null = null;
  for (const bundle of bundles) {
    if (lastDealDate === null || bundle.dealDate > lastDealDate) {
      lastDealDate = bundle.dealDate;
    }
    for (const payment of bundle.ledger.payments) {
      if (lastPaymentDate === null || payment.paymentDate > lastPaymentDate) {
        lastPaymentDate = payment.paymentDate;
      }
    }
    for (const plan of bundle.ledger.plans) {
      if (plan.outstandingCents > 0 && (nextDueDate === null || plan.dueDate < nextDueDate)) {
        nextDueDate = plan.dueDate;
      }
    }
  }

  return {
    customerId,
    customerName,
    dealCount: bundles.length,
    totalDealAmountCents,
    totalPaidCents,
    receivableCents,
    overdueCents,
    paymentStatus,
    associatedExpenseCents,
    netContributionCents: computeNetContributionCents(totalPaidCents, associatedExpenseCents),
    lastDealDate,
    lastPaymentDate,
    nextDueDate,
  };
}

function buildWonCustomerMetricRows(context: CustomerMetricContext): WonCustomerMetricsRow[] {
  const rows: WonCustomerMetricsRow[] = [];
  for (const [customerId, customerBundles] of context.bundlesByCustomer) {
    const metrics = buildCustomerMetrics(
      customerId,
      context.customerNames.get(customerId) ?? '',
      customerBundles,
      context.expenseByCustomer.get(customerId) ?? 0,
    );
    rows.push({
      metrics: { ...metrics, paymentStatus: metrics.paymentStatus ?? 'unpaid' },
      dealDates: customerBundles.map((bundle) => bundle.dealDate),
    });
  }
  return rows;
}

/** 全部已成交客户（名下至少存在一张生效成交单）的累计指标，与已成交客户列表、客户详情共用同一口径 */
export function listWonCustomerMetricsRows(
  ctx: ServiceContext,
  accountId: number,
): WonCustomerMetricsRow[] {
  const account = assertId('accountId', accountId, '账号 ID');
  return buildWonCustomerMetricRows(loadCustomerMetricContext(ctx, account));
}

export function getExpenseCategoryBreakdown(
  ctx: ServiceContext,
  accountId: number,
  month: string,
): ExpenseCategoryBreakdownData {
  const account = assertId('accountId', accountId, '账号 ID');
  const targetMonth = validateMonth(month);
  const amountByCategory = new Map<ExpenseCategory, number>();
  for (const expense of loadActiveExpenses(ctx, account)) {
    if (!isDateOnlyInMonth(expense.expenseDate, targetMonth)) {
      continue;
    }
    amountByCategory.set(
      expense.category,
      (amountByCategory.get(expense.category) ?? 0) + expense.amountCents,
    );
  }
  const items = EXPENSE_CATEGORIES.map((category) => ({
    category,
    amountCents: amountByCategory.get(category) ?? 0,
  }));
  return {
    month: targetMonth,
    totalCents: sumCents(items.map((item) => item.amountCents)),
    items,
  };
}

export function getMonthlyOverview(
  ctx: ServiceContext,
  accountId: number,
  month: string,
): MonthlyOverviewData {
  const account = assertId('accountId', accountId, '账号 ID');
  const targetMonth = validateMonth(month);
  const db = ctx.db;

  const customerRows = db
    .prepare('SELECT created_at FROM customers WHERE account_id = ? AND archived_at IS NULL')
    .all(account) as unknown as Array<{ created_at: string }>;
  const newCustomersCount = customerRows.filter((row) =>
    isTimestampInMonth(row.created_at, targetMonth),
  ).length;

  const followUpRows = db
    .prepare(
      `SELECT f.follow_up_at FROM follow_ups f
       JOIN customers c ON c.id = f.customer_id AND c.account_id = f.account_id
       WHERE f.account_id = ? AND c.archived_at IS NULL`,
    )
    .all(account) as unknown as Array<{ follow_up_at: string }>;
  const followUpCount = followUpRows.filter((row) =>
    isTimestampInMonth(row.follow_up_at, targetMonth),
  ).length;

  const bundles = loadActiveDealLedgerBundles(ctx, account);
  const dealAmountCents = sumCents(
    bundles
      .filter((bundle) => isDateOnlyInMonth(bundle.dealDate, targetMonth))
      .map((bundle) => bundle.ledger.dealAmountCents),
  );
  const receivableBalanceCents = sumCents(bundles.map((bundle) => bundle.ledger.outstandingCents));
  const overdueAmountCents = sumCents(bundles.map((bundle) => bundle.ledger.overdueCents));
  const paymentAmountCents = sumCents(
    bundles.flatMap((bundle) =>
      bundle.ledger.payments
        .filter((payment) => isDateOnlyInMonth(payment.paymentDate, targetMonth))
        .map((payment) => payment.amountCents),
    ),
  );
  const expenseAmountCents = getExpenseCategoryBreakdown(ctx, account, targetMonth).totalCents;

  return {
    month: targetMonth,
    newCustomersCount,
    followUpCount,
    dealAmountCents,
    paymentAmountCents,
    receivableBalanceCents,
    overdueAmountCents,
    expenseAmountCents,
    netContributionCents: computeNetContributionCents(paymentAmountCents, expenseAmountCents),
  };
}

export function getCustomerStageDistribution(
  ctx: ServiceContext,
  accountId: number,
): CustomerStageDistributionData {
  const account = assertId('accountId', accountId, '账号 ID');
  const rows = ctx.db
    .prepare(
      `SELECT stage, COUNT(*) AS total FROM customers
       WHERE account_id = ? AND archived_at IS NULL
       GROUP BY stage`,
    )
    .all(account) as unknown as Array<{ stage: CustomerStage; total: number }>;
  const countByStage = new Map<CustomerStage, number>();
  for (const row of rows) {
    countByStage.set(row.stage, Number(row.total));
  }
  const items = CUSTOMER_STAGES.map((stage) => ({
    stage,
    count: countByStage.get(stage) ?? 0,
  }));
  return {
    total: items.reduce((sum, item) => sum + item.count, 0),
    items,
  };
}

export function getCustomerContributionRanking(
  ctx: ServiceContext,
  accountId: number,
  options: CustomerContributionRankingOptions = {},
): CustomerContributionRankingData {
  const account = assertId('accountId', accountId, '账号 ID');
  const period = validateEnum('period', options.period ?? 'all', CONTRIBUTION_PERIODS, '统计周期');
  const targetMonth = period === 'month' ? validateMonth(options.month) : null;
  const context = loadCustomerMetricContext(ctx, account);
  const metricRows = buildWonCustomerMetricRows(context);
  let items: CustomerContributionRankingItem[];

  if (targetMonth === null) {
    items = metricRows.map(({ metrics }) => ({
      customerId: metrics.customerId,
      customerName: metrics.customerName,
      paidCents: metrics.totalPaidCents,
      associatedExpenseCents: metrics.associatedExpenseCents,
      netContributionCents: metrics.netContributionCents,
    }));
  } else {
    const month = targetMonth;
    const monthExpenseByCustomer = new Map<number, number>();
    for (const expense of context.activeExpenses) {
      if (!isDateOnlyInMonth(expense.expenseDate, month)) {
        continue;
      }
      const customerId = resolveExpenseCustomerId(expense, context.dealCustomerMap);
      if (customerId === undefined) {
        continue;
      }
      monthExpenseByCustomer.set(
        customerId,
        (monthExpenseByCustomer.get(customerId) ?? 0) + expense.amountCents,
      );
    }
    items = [];
    for (const { metrics } of metricRows) {
      const customerBundles = context.bundlesByCustomer.get(metrics.customerId) ?? [];
      const paidCents = sumCents(
        customerBundles.flatMap((bundle) =>
          bundle.ledger.payments
            .filter((payment) => isDateOnlyInMonth(payment.paymentDate, month))
            .map((payment) => payment.amountCents),
        ),
      );
      const associatedExpenseCents = monthExpenseByCustomer.get(metrics.customerId) ?? 0;
      if (paidCents === 0 && associatedExpenseCents === 0) {
        continue;
      }
      items.push({
        customerId: metrics.customerId,
        customerName: metrics.customerName,
        paidCents,
        associatedExpenseCents,
        netContributionCents: computeNetContributionCents(paidCents, associatedExpenseCents),
      });
    }
  }

  items.sort(
    (a, b) =>
      b.netContributionCents - a.netContributionCents ||
      b.paidCents - a.paidCents ||
      a.associatedExpenseCents - b.associatedExpenseCents ||
      a.customerId - b.customerId,
  );
  return { period, month: targetMonth, items };
}

function buildDueBucket(items: PaymentPlanReminderItem[]): PaymentDueBucketData {
  return {
    amountCents: sumCents(items.map((item) => item.outstandingCents)),
    count: items.length,
    items,
  };
}

/** 回款计划到期汇总：已逾期（<今天）、近 7 天（今天～今天+7）、未来 30 天（今天+8～今天+30） */
export function getPaymentDueSummary(
  ctx: ServiceContext,
  accountId: number,
): PaymentDueSummaryData {
  const account = assertId('accountId', accountId, '账号 ID');
  const today = ctx.clock.today();
  const { upcomingPayments, overduePayments } = buildPaymentPlanReminders(ctx, account, today, 30);
  const within7Boundary = addDays(today, 7);
  const dueIn7Days = upcomingPayments.filter((item) => item.dueDate <= within7Boundary);
  const dueIn8To30Days = upcomingPayments.filter((item) => item.dueDate > within7Boundary);
  return {
    today,
    overdue: buildDueBucket(overduePayments),
    dueIn7Days: buildDueBucket(dueIn7Days),
    dueIn8To30Days: buildDueBucket(dueIn8To30Days),
  };
}

export function getStatsReport(
  ctx: ServiceContext,
  accountId: number,
  options: StatsReportOptions = {},
): StatsReportData {
  const account = assertId('accountId', accountId, '账号 ID');
  const month = validateMonth(options.month ?? ctx.clock.today().slice(0, 7));
  const period = validateEnum('period', options.period ?? 'all', CONTRIBUTION_PERIODS, '统计周期');
  return {
    month,
    overview: getMonthlyOverview(ctx, account, month),
    customerStages: getCustomerStageDistribution(ctx, account),
    expenseCategories: getExpenseCategoryBreakdown(ctx, account, month),
    customerContributions: getCustomerContributionRanking(ctx, account, {
      period,
      month: period === 'month' ? month : undefined,
    }),
    paymentDue: getPaymentDueSummary(ctx, account),
  };
}

export function getCustomerCumulativeMetrics(
  ctx: ServiceContext,
  accountId: number,
  customerId: number,
): CustomerMetrics {
  const account = assertId('accountId', accountId, '账号 ID');
  const customer = assertId('customerId', customerId, '客户 ID');
  const customerRow = ctx.db
    .prepare('SELECT id, name FROM customers WHERE id = ? AND account_id = ?')
    .get(customer, account) as unknown as { id: number; name: string } | undefined;
  if (customerRow === undefined) {
    throw notFoundError('客户不存在');
  }

  const bundles = loadActiveDealLedgerBundles(ctx, account, { customerId: customer });
  const expenseRows = ctx.db
    .prepare(
      `SELECT amount_cents FROM expenses
       WHERE account_id = ? AND status = 'active'
         AND (
           customer_id = ?
           OR deal_id IN (SELECT id FROM deals WHERE account_id = ? AND customer_id = ?)
         )`,
    )
    .all(account, customer, account, customer) as unknown as Array<{ amount_cents: number }>;
  const associatedExpenseCents = sumCents(expenseRows.map((row) => Number(row.amount_cents)));

  return buildCustomerMetrics(
    Number(customerRow.id),
    customerRow.name,
    bundles,
    associatedExpenseCents,
  );
}

export function getDealCumulativeMetrics(
  ctx: ServiceContext,
  accountId: number,
  dealId: number,
): DealCumulativeMetrics {
  const account = assertId('accountId', accountId, '账号 ID');
  const deal = assertId('dealId', dealId, '成交单 ID');
  const detail = getDealDetail(ctx, account, deal);
  return {
    dealId: detail.deal.id,
    customerId: detail.deal.customerId,
    dealStatus: detail.deal.status,
    ledger: detail.ledger,
    associatedExpenseCents: detail.associatedExpenseCents,
    netContributionCents: detail.netContributionCents,
  };
}
