import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ContributionPeriod } from '../../../shared/api';
import { CUSTOMER_STAGES, EXPENSE_CATEGORIES } from '../../../shared/domain';
import type { AppError } from '../../errors';
import { archiveCustomer, createCustomer, updateCustomer } from '../customers';
import { listDealCustomers } from '../dealQueries';
import { createDeal, voidDeal } from '../deals';
import { createExpense, restoreExpense, voidExpense } from '../expenses';
import { createPayment, restorePayment, updatePayment, voidPayment } from '../payments';
import {
  getCustomerContributionRanking,
  getCustomerCumulativeMetrics,
  getCustomerStageDistribution,
  getExpenseCategoryBreakdown,
  getMonthlyOverview,
  getPaymentDueSummary,
  getStatsReport,
} from '../stats';
import { captureAppError, closeTestEnv, createTestEnv, type TestEnv } from './helpers';

let env: TestEnv;

beforeEach(() => {
  env = createTestEnv();
});

afterEach(() => {
  closeTestEnv(env);
});

function expectError(fn: () => unknown, code: string): AppError {
  const error = captureAppError(fn);
  expect(error.code).toBe(code);
  return error;
}

describe('统计页 P0 统计函数口径', () => {
  it('客户阶段分布：固定五阶段、合计等于未归档客户总数；费用类别构成：合计等于当月费用总额', () => {
    createCustomer(env, env.accountId, { name: '潜在客户1', stage: 'potential' });
    createCustomer(env, env.accountId, { name: '潜在客户2', stage: 'potential' });
    createCustomer(env, env.accountId, { name: '跟进客户', stage: 'following' });
    createCustomer(env, env.accountId, { name: '暂停客户', stage: 'paused' });
    const lost = createCustomer(env, env.accountId, { name: '流失客户' });
    updateCustomer(env, env.accountId, lost.id, { stage: 'lost', lostReason: '预算不足' });
    const archived = createCustomer(env, env.accountId, { name: '归档客户' });
    archiveCustomer(env, env.accountId, archived.id);
    const won = createCustomer(env, env.accountId, { name: '成交客户' });
    createDeal(env, env.accountId, {
      customerId: won.id,
      name: '成交单',
      dealDate: '2026-12-10',
      amountCents: 100000,
      plans: [{ amountCents: 100000, dueDate: '2026-12-20' }],
    });

    const stages = getCustomerStageDistribution(env, env.accountId);
    expect(stages).toEqual({
      total: 6,
      items: [
        { stage: 'potential', count: 2 },
        { stage: 'following', count: 1 },
        { stage: 'won', count: 1 },
        { stage: 'paused', count: 1 },
        { stage: 'lost', count: 1 },
      ],
    });
    expect(stages.items.map((item) => item.stage)).toEqual([...CUSTOMER_STAGES]);
    expect(stages.items.reduce((sum, item) => sum + item.count, 0)).toBe(stages.total);
    const activeCustomerRow = env.db
      .prepare(
        'SELECT COUNT(*) AS total FROM customers WHERE account_id = ? AND archived_at IS NULL',
      )
      .get(env.accountId) as unknown as { total: number };
    expect(stages.total).toBe(Number(activeCustomerRow.total));

    createExpense(env, env.accountId, {
      expenseDate: '2026-12-03',
      category: 'business_entertainment',
      amountCents: 5000,
      description: '12月招待1',
    });
    createExpense(env, env.accountId, {
      expenseDate: '2026-12-05',
      category: 'business_entertainment',
      amountCents: 1500,
      description: '12月招待2',
    });
    createExpense(env, env.accountId, {
      expenseDate: '2026-12-06',
      category: 'travel',
      amountCents: 2000,
      description: '12月差旅',
    });
    createExpense(env, env.accountId, {
      expenseDate: '2026-11-30',
      category: 'gift',
      amountCents: 700,
      description: '11月礼品',
    });
    const voided = createExpense(env, env.accountId, {
      expenseDate: '2026-12-07',
      category: 'gift',
      amountCents: 9999,
      description: '已作废费用',
    });
    voidExpense(env, env.accountId, voided.id);

    const december = getExpenseCategoryBreakdown(env, env.accountId, '2026-12');
    expect(december.month).toBe('2026-12');
    expect(december.items.map((item) => item.category)).toEqual([...EXPENSE_CATEGORIES]);
    expect(december.items).toEqual([
      { category: 'business_entertainment', amountCents: 6500 },
      { category: 'travel', amountCents: 2000 },
      { category: 'gift', amountCents: 0 },
      { category: 'sample', amountCents: 0 },
      { category: 'promotion', amountCents: 0 },
      { category: 'office_communication', amountCents: 0 },
      { category: 'other', amountCents: 0 },
    ]);
    expect(december.totalCents).toBe(8500);
    expect(december.totalCents).toBe(
      december.items.reduce((sum, item) => sum + item.amountCents, 0),
    );
    expect(getMonthlyOverview(env, env.accountId, '2026-12').expenseAmountCents).toBe(
      december.totalCents,
    );

    const november = getExpenseCategoryBreakdown(env, env.accountId, '2026-11');
    expect(november.totalCents).toBe(700);
    expect(november.items.find((item) => item.category === 'gift')?.amountCents).toBe(700);
    expect(getMonthlyOverview(env, env.accountId, '2026-11').expenseAmountCents).toBe(
      november.totalCents,
    );

    expectError(
      () => getExpenseCategoryBreakdown(env, env.accountId, '2026-13'),
      'VALIDATION_ERROR',
    );
  });

  it('费用作废后不计入类别与月度统计，恢复后重新计入', () => {
    env.setNow('2026-12-18T02:00:00.000Z');
    const expense = createExpense(env, env.accountId, {
      expenseDate: '2026-12-10',
      category: 'travel',
      amountCents: 1200,
      description: '可恢复费用',
      customerId: null,
    });
    expect(getExpenseCategoryBreakdown(env, env.accountId, '2026-12').totalCents).toBe(1200);
    expect(getMonthlyOverview(env, env.accountId, '2026-12')).toMatchObject({
      expenseAmountCents: 1200,
      netContributionCents: -1200,
    });

    voidExpense(env, env.accountId, expense.id);
    expect(getExpenseCategoryBreakdown(env, env.accountId, '2026-12').totalCents).toBe(0);
    expect(getMonthlyOverview(env, env.accountId, '2026-12')).toMatchObject({
      expenseAmountCents: 0,
      netContributionCents: 0,
    });

    restoreExpense(env, env.accountId, expense.id);
    expect(getExpenseCategoryBreakdown(env, env.accountId, '2026-12').totalCents).toBe(1200);
    expect(getMonthlyOverview(env, env.accountId, '2026-12')).toMatchObject({
      expenseAmountCents: 1200,
      netContributionCents: -1200,
    });
  });

  it('客户贡献排行：全部周期与已成交客户列表一致；按月份按当月回款与当月关联费用计算', () => {
    const customerA = createCustomer(env, env.accountId, { name: 'A客户' });
    const dealA = createDeal(env, env.accountId, {
      customerId: customerA.id,
      name: 'A成交单',
      dealDate: '2026-11-05',
      amountCents: 100000,
      plans: [
        { amountCents: 60000, dueDate: '2026-11-20' },
        { amountCents: 40000, dueDate: '2026-12-20' },
      ],
    });
    createPayment(env, env.accountId, {
      dealId: dealA.id,
      paymentDate: '2026-11-15',
      amountCents: 30000,
      method: 'bank_transfer',
    });
    createPayment(env, env.accountId, {
      dealId: dealA.id,
      paymentDate: '2026-12-05',
      amountCents: 20000,
      method: 'wechat',
    });
    createExpense(env, env.accountId, {
      expenseDate: '2026-11-10',
      category: 'travel',
      amountCents: 1000,
      description: 'A客户11月差旅',
      customerId: customerA.id,
    });
    createExpense(env, env.accountId, {
      expenseDate: '2026-12-03',
      category: 'gift',
      amountCents: 3000,
      description: 'A成交单12月礼品',
      dealId: dealA.id,
    });
    const voidedExpense = createExpense(env, env.accountId, {
      expenseDate: '2026-12-04',
      category: 'gift',
      amountCents: 9999,
      description: 'A客户作废费用',
      customerId: customerA.id,
    });
    voidExpense(env, env.accountId, voidedExpense.id);

    const customerB = createCustomer(env, env.accountId, { name: 'B客户' });
    createDeal(env, env.accountId, {
      customerId: customerB.id,
      name: 'B成交单',
      dealDate: '2026-12-01',
      amountCents: 50000,
      plans: [{ amountCents: 50000, dueDate: '2026-12-15' }],
    });

    const customerC = createCustomer(env, env.accountId, { name: 'C客户' });
    const dealC = createDeal(env, env.accountId, {
      customerId: customerC.id,
      name: 'C成交单',
      dealDate: '2026-11-20',
      amountCents: 80000,
      plans: [{ amountCents: 80000, dueDate: '2026-12-10' }],
    });
    createPayment(env, env.accountId, {
      dealId: dealC.id,
      paymentDate: '2026-11-25',
      amountCents: 60000,
      method: 'cash',
    });
    createExpense(env, env.accountId, {
      expenseDate: '2026-11-28',
      category: 'sample',
      amountCents: 2000,
      description: 'C客户11月样品',
      customerId: customerC.id,
    });
    createExpense(env, env.accountId, {
      expenseDate: '2026-12-10',
      category: 'promotion',
      amountCents: 5000,
      description: 'C客户12月推广',
      customerId: customerC.id,
    });

    const customerD = createCustomer(env, env.accountId, { name: 'D潜在客户' });
    createExpense(env, env.accountId, {
      expenseDate: '2026-12-06',
      category: 'other',
      amountCents: 4000,
      description: 'D潜在客户12月费用',
      customerId: customerD.id,
    });
    createExpense(env, env.accountId, {
      expenseDate: '2026-12-07',
      category: 'other',
      amountCents: 6000,
      description: '未归属公共费用',
    });

    const customerF = createCustomer(env, env.accountId, { name: 'F作废成交客户' });
    const dealF = createDeal(env, env.accountId, {
      customerId: customerF.id,
      name: 'F成交单',
      dealDate: '2026-12-02',
      amountCents: 20000,
      plans: [{ amountCents: 20000, dueDate: '2026-12-15' }],
    });
    createExpense(env, env.accountId, {
      expenseDate: '2026-12-08',
      category: 'travel',
      amountCents: 700,
      description: 'F客户12月差旅',
      customerId: customerF.id,
    });
    voidDeal(env, env.accountId, dealF.id, { fallbackStage: 'following' });

    const allPeriod = getCustomerContributionRanking(env, env.accountId, { period: 'all' });
    expect(allPeriod.period).toBe('all');
    expect(allPeriod.month).toBeNull();
    expect(
      allPeriod.items.map((item) => [
        item.customerName,
        item.paidCents,
        item.associatedExpenseCents,
        item.netContributionCents,
      ]),
    ).toEqual([
      ['C客户', 60000, 7000, 53000],
      ['A客户', 50000, 4000, 46000],
      ['B客户', 0, 0, 0],
    ]);

    const dealCustomers = listDealCustomers(env, env.accountId, { pageSize: 100 });
    expect(dealCustomers.total).toBe(allPeriod.items.length);
    const listById = new Map(dealCustomers.items.map((item) => [item.customerId, item]));
    for (const item of allPeriod.items) {
      const listItem = listById.get(item.customerId);
      if (listItem === undefined) {
        throw new Error(`已成交客户列表缺少客户 ${item.customerId}`);
      }
      expect(item).toEqual({
        customerId: listItem.customerId,
        customerName: listItem.customerName,
        paidCents: listItem.totalPaidCents,
        associatedExpenseCents: listItem.associatedExpenseCents,
        netContributionCents: listItem.netContributionCents,
      });
      const metrics = getCustomerCumulativeMetrics(env, env.accountId, item.customerId);
      expect(item.paidCents).toBe(metrics.totalPaidCents);
      expect(item.associatedExpenseCents).toBe(metrics.associatedExpenseCents);
      expect(item.netContributionCents).toBe(metrics.netContributionCents);
    }

    const december = getCustomerContributionRanking(env, env.accountId, {
      period: 'month',
      month: '2026-12',
    });
    expect(december).toEqual({
      period: 'month',
      month: '2026-12',
      items: [
        {
          customerId: customerA.id,
          customerName: 'A客户',
          paidCents: 20000,
          associatedExpenseCents: 3000,
          netContributionCents: 17000,
        },
        {
          customerId: customerC.id,
          customerName: 'C客户',
          paidCents: 0,
          associatedExpenseCents: 5000,
          netContributionCents: -5000,
        },
      ],
    });

    const november = getCustomerContributionRanking(env, env.accountId, {
      period: 'month',
      month: '2026-11',
    });
    expect(november).toEqual({
      period: 'month',
      month: '2026-11',
      items: [
        {
          customerId: customerC.id,
          customerName: 'C客户',
          paidCents: 60000,
          associatedExpenseCents: 2000,
          netContributionCents: 58000,
        },
        {
          customerId: customerA.id,
          customerName: 'A客户',
          paidCents: 30000,
          associatedExpenseCents: 1000,
          netContributionCents: 29000,
        },
      ],
    });

    expectError(
      () => getCustomerContributionRanking(env, env.accountId, { period: 'month' }),
      'VALIDATION_ERROR',
    );
    expectError(
      () =>
        getCustomerContributionRanking(env, env.accountId, {
          period: 'week' as ContributionPeriod,
        }),
      'VALIDATION_ERROR',
    );
  });

  it('回款到期汇总：已逾期、近 7 天、第 8～30 天互不重叠且明细金额与汇总一致', () => {
    env.setNow('2026-12-18T02:00:00.000Z');
    const customerA = createCustomer(env, env.accountId, { name: 'A客户' });
    const dealA = createDeal(env, env.accountId, {
      customerId: customerA.id,
      name: 'A成交单',
      dealDate: '2026-12-01',
      amountCents: 15500,
      plans: [
        { amountCents: 500, dueDate: '2026-12-17' },
        { amountCents: 1000, dueDate: '2026-12-18' },
        { amountCents: 2000, dueDate: '2026-12-25' },
        { amountCents: 3000, dueDate: '2026-12-26' },
        { amountCents: 4000, dueDate: '2027-01-17' },
        { amountCents: 5000, dueDate: '2027-01-18' },
      ],
    });
    createPayment(env, env.accountId, {
      dealId: dealA.id,
      paymentDate: '2026-12-18',
      amountCents: 200,
      method: 'cash',
    });

    const customerB = createCustomer(env, env.accountId, { name: 'B客户' });
    createDeal(env, env.accountId, {
      customerId: customerB.id,
      name: 'B成交单',
      dealDate: '2026-12-01',
      amountCents: 10500,
      plans: [
        { amountCents: 9000, dueDate: '2026-12-10' },
        { amountCents: 1500, dueDate: '2026-12-20' },
      ],
    });

    const customerC = createCustomer(env, env.accountId, { name: 'C客户' });
    const dealC = createDeal(env, env.accountId, {
      customerId: customerC.id,
      name: 'C成交单',
      dealDate: '2026-12-01',
      amountCents: 1000,
      plans: [{ amountCents: 1000, dueDate: '2026-12-19' }],
    });
    createPayment(env, env.accountId, {
      dealId: dealC.id,
      paymentDate: '2026-12-18',
      amountCents: 1000,
      method: 'bank_transfer',
    });

    const customerD = createCustomer(env, env.accountId, { name: 'D客户' });
    const dealD = createDeal(env, env.accountId, {
      customerId: customerD.id,
      name: 'D成交单',
      dealDate: '2026-12-01',
      amountCents: 2000,
      plans: [{ amountCents: 2000, dueDate: '2026-12-19' }],
    });
    voidDeal(env, env.accountId, dealD.id, { fallbackStage: 'following' });

    const summary = getPaymentDueSummary(env, env.accountId);
    expect(summary.today).toBe('2026-12-18');

    expect(
      summary.overdue.items.map((item) => [
        item.customerName,
        item.dealName,
        item.planName,
        item.dueDate,
        item.outstandingCents,
        item.overdueDays,
      ]),
    ).toEqual([
      ['B客户', 'B成交单', '第 1 期', '2026-12-10', 9000, 8],
      ['A客户', 'A成交单', '第 1 期', '2026-12-17', 300, 1],
    ]);
    expect(summary.overdue.count).toBe(2);
    expect(summary.overdue.amountCents).toBe(9300);
    expect(summary.overdue.amountCents).toBe(
      summary.overdue.items.reduce((sum, item) => sum + item.outstandingCents, 0),
    );

    expect(
      summary.dueIn7Days.items.map((item) => [
        item.customerName,
        item.dueDate,
        item.outstandingCents,
        item.daysUntilDue,
      ]),
    ).toEqual([
      ['A客户', '2026-12-18', 1000, 0],
      ['B客户', '2026-12-20', 1500, 2],
      ['A客户', '2026-12-25', 2000, 7],
    ]);
    expect(summary.dueIn7Days.count).toBe(3);
    expect(summary.dueIn7Days.amountCents).toBe(4500);

    expect(
      summary.dueIn8To30Days.items.map((item) => [
        item.customerName,
        item.dueDate,
        item.outstandingCents,
        item.daysUntilDue,
      ]),
    ).toEqual([
      ['A客户', '2026-12-26', 3000, 8],
      ['A客户', '2027-01-17', 4000, 30],
    ]);
    expect(summary.dueIn8To30Days.count).toBe(2);
    expect(summary.dueIn8To30Days.amountCents).toBe(7000);
    expect(
      summary.dueIn8To30Days.amountCents ===
        summary.dueIn8To30Days.items.reduce((sum, item) => sum + item.outstandingCents, 0),
    ).toBe(true);

    expect(getMonthlyOverview(env, env.accountId, '2026-12').overdueAmountCents).toBe(
      summary.overdue.amountCents,
    );

    const otherAccountId = env.createAccount('other');
    const emptySummary = getPaymentDueSummary(env, otherAccountId);
    expect(emptySummary).toEqual({
      today: '2026-12-18',
      overdue: { amountCents: 0, count: 0, items: [] },
      dueIn7Days: { amountCents: 0, count: 0, items: [] },
      dueIn8To30Days: { amountCents: 0, count: 0, items: [] },
    });
  });

  it('回款编辑、作废、恢复后，月度统计、客户指标与到期汇总同步重算', () => {
    env.setNow('2026-12-18T02:00:00.000Z');
    const customer = createCustomer(env, env.accountId, { name: '重算客户' });
    const deal = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '重算成交单',
      dealDate: '2026-12-01',
      amountCents: 10000,
      plans: [
        { amountCents: 5000, dueDate: '2026-12-10' },
        { amountCents: 5000, dueDate: '2026-12-25' },
      ],
    });
    const payment = createPayment(env, env.accountId, {
      dealId: deal.id,
      paymentDate: '2026-12-12',
      amountCents: 5000,
      method: 'cash',
    });

    const afterCreate = getMonthlyOverview(env, env.accountId, '2026-12');
    expect(afterCreate).toMatchObject({
      paymentAmountCents: 5000,
      receivableBalanceCents: 5000,
      overdueAmountCents: 0,
    });
    expect(getCustomerCumulativeMetrics(env, env.accountId, customer.id)).toMatchObject({
      totalPaidCents: 5000,
      receivableCents: 5000,
      overdueCents: 0,
      paymentStatus: 'partial',
    });

    voidPayment(env, env.accountId, payment.id);
    const afterVoid = getMonthlyOverview(env, env.accountId, '2026-12');
    expect(afterVoid).toMatchObject({
      paymentAmountCents: 0,
      receivableBalanceCents: 10000,
      overdueAmountCents: 5000,
    });
    const dueAfterVoid = getPaymentDueSummary(env, env.accountId);
    expect(dueAfterVoid.overdue.amountCents).toBe(5000);
    expect(dueAfterVoid.dueIn7Days.amountCents).toBe(5000);
    expect(getCustomerCumulativeMetrics(env, env.accountId, customer.id)).toMatchObject({
      totalPaidCents: 0,
      overdueCents: 5000,
      paymentStatus: 'overdue',
    });

    restorePayment(env, env.accountId, payment.id);
    updatePayment(env, env.accountId, payment.id, {
      paymentDate: '2026-11-20',
      amountCents: 4000,
    });
    expect(getMonthlyOverview(env, env.accountId, '2026-12')).toMatchObject({
      paymentAmountCents: 0,
      receivableBalanceCents: 6000,
      overdueAmountCents: 1000,
    });
    expect(getMonthlyOverview(env, env.accountId, '2026-11').paymentAmountCents).toBe(4000);
    const dueAfterEdit = getPaymentDueSummary(env, env.accountId);
    expect(dueAfterEdit.overdue.amountCents).toBe(1000);
    expect(dueAfterEdit.dueIn7Days.amountCents).toBe(5000);
    expect(getCustomerCumulativeMetrics(env, env.accountId, customer.id)).toMatchObject({
      totalPaidCents: 4000,
      receivableCents: 6000,
      overdueCents: 1000,
      lastPaymentDate: '2026-11-20',
    });
  });

  it('统计报表聚合复用各统计函数，默认当前月份并隔离不同账号数据', () => {
    env.setNow('2026-12-18T02:00:00.000Z');
    const customer = createCustomer(env, env.accountId, { name: '报表客户' });
    const deal = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '报表成交单',
      dealDate: '2026-12-05',
      amountCents: 10000,
      plans: [{ amountCents: 10000, dueDate: '2026-12-20' }],
    });
    createPayment(env, env.accountId, {
      dealId: deal.id,
      paymentDate: '2026-12-12',
      amountCents: 4000,
      method: 'cash',
    });
    createExpense(env, env.accountId, {
      expenseDate: '2026-12-11',
      category: 'travel',
      amountCents: 500,
      description: '报表差旅',
      customerId: customer.id,
    });

    const report = getStatsReport(env, env.accountId, {
      month: '2026-12',
      period: 'all',
    });
    expect(report.month).toBe('2026-12');
    expect(report.overview).toEqual(getMonthlyOverview(env, env.accountId, '2026-12'));
    expect(report.customerStages).toEqual(getCustomerStageDistribution(env, env.accountId));
    expect(report.customerStages.total).toBe(
      report.customerStages.items.reduce((sum, item) => sum + item.count, 0),
    );
    expect(report.expenseCategories).toEqual(
      getExpenseCategoryBreakdown(env, env.accountId, '2026-12'),
    );
    expect(report.expenseCategories.totalCents).toBe(report.overview.expenseAmountCents);
    expect(report.customerContributions).toEqual(
      getCustomerContributionRanking(env, env.accountId, { period: 'all' }),
    );
    expect(report.customerContributions.items).toEqual([
      {
        customerId: customer.id,
        customerName: '报表客户',
        paidCents: 4000,
        associatedExpenseCents: 500,
        netContributionCents: 3500,
      },
    ]);
    expect(report.paymentDue).toEqual(getPaymentDueSummary(env, env.accountId));
    expect(report.paymentDue.dueIn7Days.amountCents).toBe(6000);

    const monthReport = getStatsReport(env, env.accountId, {
      month: '2026-12',
      period: 'month',
    });
    expect(monthReport.customerContributions).toEqual({
      period: 'month',
      month: '2026-12',
      items: [
        {
          customerId: customer.id,
          customerName: '报表客户',
          paidCents: 4000,
          associatedExpenseCents: 500,
          netContributionCents: 3500,
        },
      ],
    });

    const defaultReport = getStatsReport(env, env.accountId);
    expect(defaultReport.month).toBe('2026-12');
    expect(defaultReport.customerContributions.period).toBe('all');
    expect(defaultReport.overview).toEqual(report.overview);

    expectError(() => getStatsReport(env, env.accountId, { month: '2026-13' }), 'VALIDATION_ERROR');
    expectError(
      () =>
        getStatsReport(env, env.accountId, {
          month: '2026-12',
          period: 'week' as ContributionPeriod,
        }),
      'VALIDATION_ERROR',
    );

    const otherAccountId = env.createAccount('other');
    const otherReport = getStatsReport(env, otherAccountId, { month: '2026-12' });
    expect(otherReport).toEqual({
      month: '2026-12',
      overview: {
        month: '2026-12',
        newCustomersCount: 0,
        followUpCount: 0,
        dealAmountCents: 0,
        paymentAmountCents: 0,
        receivableBalanceCents: 0,
        overdueAmountCents: 0,
        expenseAmountCents: 0,
        netContributionCents: 0,
      },
      customerStages: {
        total: 0,
        items: CUSTOMER_STAGES.map((stage) => ({ stage, count: 0 })),
      },
      expenseCategories: {
        month: '2026-12',
        totalCents: 0,
        items: EXPENSE_CATEGORIES.map((category) => ({ category, amountCents: 0 })),
      },
      customerContributions: { period: 'all', month: null, items: [] },
      paymentDue: {
        today: '2026-12-18',
        overdue: { amountCents: 0, count: 0, items: [] },
        dueIn7Days: { amountCents: 0, count: 0, items: [] },
        dueIn8To30Days: { amountCents: 0, count: 0, items: [] },
      },
    });
  });
});
