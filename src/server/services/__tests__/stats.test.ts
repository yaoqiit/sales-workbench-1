import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppError } from '../../errors';
import { archiveCustomer, createCustomer } from '../customers';
import { createDeal } from '../deals';
import { createExpense, voidExpense } from '../expenses';
import { createFollowUp } from '../followUps';
import { createPayment } from '../payments';
import {
  getCustomerCumulativeMetrics,
  getDealCumulativeMetrics,
  getMonthlyOverview,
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

describe('统计与复盘口径', () => {
  it('月度概览按成交日期、回款日期、费用日期归属；实时应收与逾期为当前快照；归档与作废不计入', () => {
    env.setNow('2026-11-15T02:00:00.000Z');
    const customerA = createCustomer(env, env.accountId, { name: 'A客户' });

    env.setNow('2026-11-25T02:00:00.000Z');
    const dealA = createDeal(env, env.accountId, {
      customerId: customerA.id,
      name: 'A成交单',
      dealDate: '2026-11-25',
      amountCents: 100000,
      plans: [
        { amountCents: 60000, dueDate: '2026-11-25' },
        { amountCents: 40000, dueDate: '2026-12-10' },
      ],
    });

    env.setNow('2026-11-28T02:00:00.000Z');
    createPayment(env, env.accountId, {
      dealId: dealA.id,
      paymentDate: '2026-11-28',
      amountCents: 20000,
      method: 'bank_transfer',
    });
    createExpense(env, env.accountId, {
      expenseDate: '2026-11-20',
      category: 'travel',
      amountCents: 1000,
      description: '11月差旅',
      customerId: customerA.id,
      payer: 'personal_advance',
      reimbursementStatus: 'reimbursed',
    });

    env.setNow('2026-12-02T02:00:00.000Z');
    createFollowUp(env, env.accountId, customerA.id, {
      followUpAt: '2026-11-30T15:59:59.000Z',
      method: 'phone',
      content: '11月30日深夜（上海11月30日）',
    });
    createFollowUp(env, env.accountId, customerA.id, {
      followUpAt: '2026-11-30T16:30:00.000Z',
      method: 'phone',
      content: '上海时间12月1日凌晨',
    });
    const customerB = createCustomer(env, env.accountId, { name: 'B客户' });
    const customerArchived = createCustomer(env, env.accountId, { name: '归档客户' });
    createFollowUp(env, env.accountId, customerArchived.id, {
      followUpAt: '2026-12-02T01:00:00.000Z',
      method: 'wechat',
      content: '归档客户跟进',
      nextFollowUpDate: '2026-12-20',
    });
    archiveCustomer(env, env.accountId, customerArchived.id);

    env.setNow('2026-12-05T02:00:00.000Z');
    const dealB = createDeal(env, env.accountId, {
      customerId: customerB.id,
      name: 'B成交单',
      dealDate: '2026-12-05',
      amountCents: 200000,
      plans: [
        { amountCents: 100000, dueDate: '2026-12-18' },
        { amountCents: 100000, dueDate: '2027-01-05' },
      ],
    });

    env.setNow('2026-12-12T02:00:00.000Z');
    createPayment(env, env.accountId, {
      dealId: dealA.id,
      paymentDate: '2026-12-12',
      amountCents: 50000,
      method: 'wechat',
    });

    env.setNow('2026-12-18T02:00:00.000Z');
    createPayment(env, env.accountId, {
      dealId: dealB.id,
      paymentDate: '2026-12-18',
      amountCents: 100000,
      method: 'bank_transfer',
    });

    createExpense(env, env.accountId, {
      expenseDate: '2026-12-03',
      category: 'business_entertainment',
      amountCents: 5000,
      description: '12月招待A',
      customerId: customerA.id,
    });
    createExpense(env, env.accountId, {
      expenseDate: '2026-12-04',
      category: 'gift',
      amountCents: 3000,
      description: '12月礼品B',
      customerId: customerB.id,
      dealId: dealB.id,
      payer: 'company_direct',
    });
    createExpense(env, env.accountId, {
      expenseDate: '2026-12-06',
      category: 'other',
      amountCents: 2000,
      description: '12月未归属费用',
    });
    const voidedExpense = createExpense(env, env.accountId, {
      expenseDate: '2026-12-07',
      category: 'gift',
      amountCents: 9999,
      description: '作废费用',
      customerId: customerA.id,
    });
    voidExpense(env, env.accountId, voidedExpense.id);

    expect(getMonthlyOverview(env, env.accountId, '2026-12')).toEqual({
      month: '2026-12',
      newCustomersCount: 1,
      followUpCount: 1,
      dealAmountCents: 200000,
      paymentAmountCents: 150000,
      receivableBalanceCents: 130000,
      overdueAmountCents: 30000,
      expenseAmountCents: 10000,
      netContributionCents: 140000,
    });

    expect(getMonthlyOverview(env, env.accountId, '2026-11')).toEqual({
      month: '2026-11',
      newCustomersCount: 1,
      followUpCount: 1,
      dealAmountCents: 100000,
      paymentAmountCents: 20000,
      receivableBalanceCents: 130000,
      overdueAmountCents: 30000,
      expenseAmountCents: 1000,
      netContributionCents: 19000,
    });

    expect(getMonthlyOverview(env, env.accountId, '2026-10')).toEqual({
      month: '2026-10',
      newCustomersCount: 0,
      followUpCount: 0,
      dealAmountCents: 0,
      paymentAmountCents: 0,
      receivableBalanceCents: 130000,
      overdueAmountCents: 30000,
      expenseAmountCents: 0,
      netContributionCents: 0,
    });

    expectError(() => getMonthlyOverview(env, env.accountId, '2026-13'), 'VALIDATION_ERROR');
    expectError(() => getMonthlyOverview(env, env.accountId, '2026-1'), 'VALIDATION_ERROR');

    expect(getCustomerCumulativeMetrics(env, env.accountId, customerA.id)).toEqual({
      customerId: customerA.id,
      customerName: 'A客户',
      dealCount: 1,
      totalDealAmountCents: 100000,
      totalPaidCents: 70000,
      receivableCents: 30000,
      overdueCents: 30000,
      paymentStatus: 'overdue',
      associatedExpenseCents: 6000,
      netContributionCents: 64000,
      lastDealDate: '2026-11-25',
      lastPaymentDate: '2026-12-12',
      nextDueDate: '2026-12-10',
    });
    expect(getCustomerCumulativeMetrics(env, env.accountId, customerB.id)).toEqual({
      customerId: customerB.id,
      customerName: 'B客户',
      dealCount: 1,
      totalDealAmountCents: 200000,
      totalPaidCents: 100000,
      receivableCents: 100000,
      overdueCents: 0,
      paymentStatus: 'partial',
      associatedExpenseCents: 3000,
      netContributionCents: 97000,
      lastDealDate: '2026-12-05',
      lastPaymentDate: '2026-12-18',
      nextDueDate: '2027-01-05',
    });
    expect(getCustomerCumulativeMetrics(env, env.accountId, customerArchived.id)).toMatchObject({
      dealCount: 0,
      totalDealAmountCents: 0,
      totalPaidCents: 0,
      receivableCents: 0,
      overdueCents: 0,
      paymentStatus: null,
      associatedExpenseCents: 0,
      netContributionCents: 0,
      lastDealDate: null,
      lastPaymentDate: null,
      nextDueDate: null,
    });

    const dealMetricsB = getDealCumulativeMetrics(env, env.accountId, dealB.id);
    expect(dealMetricsB).toMatchObject({
      dealId: dealB.id,
      customerId: customerB.id,
      dealStatus: 'active',
      associatedExpenseCents: 3000,
      netContributionCents: 97000,
    });
    expect(dealMetricsB.ledger.status).toBe('partial');
    const dealMetricsA = getDealCumulativeMetrics(env, env.accountId, dealA.id);
    expect(dealMetricsA).toMatchObject({
      associatedExpenseCents: 0,
      netContributionCents: 70000,
    });
    expect(dealMetricsA.ledger.status).toBe('overdue');
  });

  it('空数据月份全为 0，净贡献可为负数', () => {
    expect(getMonthlyOverview(env, env.accountId, '2026-12')).toEqual({
      month: '2026-12',
      newCustomersCount: 0,
      followUpCount: 0,
      dealAmountCents: 0,
      paymentAmountCents: 0,
      receivableBalanceCents: 0,
      overdueAmountCents: 0,
      expenseAmountCents: 0,
      netContributionCents: 0,
    });
    createExpense(env, env.accountId, {
      expenseDate: '2026-12-18',
      category: 'gift',
      amountCents: 1234,
      description: '无回款费用',
    });
    const negative = getMonthlyOverview(env, env.accountId, '2026-12');
    expect(negative.expenseAmountCents).toBe(1234);
    expect(negative.netContributionCents).toBe(-1234);
  });

  it('已成交客户回款状态跨多张成交单聚合：任一逾期优先', () => {
    const customer = createCustomer(env, env.accountId, { name: '多单客户' });
    const settledDeal = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '已结清单',
      dealDate: '2026-12-01',
      amountCents: 10000,
      plans: [{ amountCents: 10000, dueDate: '2026-12-10' }],
    });
    createPayment(env, env.accountId, {
      dealId: settledDeal.id,
      paymentDate: '2026-12-05',
      amountCents: 10000,
      method: 'cash',
    });
    createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '逾期单',
      dealDate: '2026-12-02',
      amountCents: 20000,
      plans: [{ amountCents: 20000, dueDate: '2026-12-17' }],
    });
    const metrics = getCustomerCumulativeMetrics(env, env.accountId, customer.id);
    expect(metrics.paymentStatus).toBe('overdue');
    expect(metrics.dealCount).toBe(2);
    expect(metrics.totalDealAmountCents).toBe(30000);
    expect(metrics.totalPaidCents).toBe(10000);
    expect(metrics.receivableCents).toBe(20000);
    expect(metrics.overdueCents).toBe(20000);
  });
});
