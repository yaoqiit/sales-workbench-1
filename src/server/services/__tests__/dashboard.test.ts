import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { archiveCustomer, createCustomer, updateCustomer } from '../customers';
import { getDashboardReminders } from '../dashboard';
import { createDeal } from '../deals';
import { createExpense, voidExpense } from '../expenses';
import { createFollowUp } from '../followUps';
import { createPayment } from '../payments';
import { closeTestEnv, createTestEnv, type TestEnv } from './helpers';

let env: TestEnv;

beforeEach(() => {
  env = createTestEnv();
});

afterEach(() => {
  closeTestEnv(env);
});

describe('首页提醒口径', () => {
  it('首页提醒：今日/逾期跟进、近7天待回款、逾期回款与待报销汇总', () => {
    const todayCustomer = createCustomer(env, env.accountId, { name: '今日跟进客户' });
    createFollowUp(env, env.accountId, todayCustomer.id, {
      followUpAt: '2026-12-17T02:00:00.000Z',
      method: 'phone',
      content: '约定今日回访',
      nextFollowUpDate: '2026-12-18',
    });
    const overdueCustomer = createCustomer(env, env.accountId, { name: '逾期跟进客户' });
    createFollowUp(env, env.accountId, overdueCustomer.id, {
      followUpAt: '2026-12-10T02:00:00.000Z',
      method: 'phone',
      content: '较久以前',
      nextFollowUpDate: '2026-12-15',
    });
    const lostCustomer = createCustomer(env, env.accountId, { name: '流失客户' });
    createFollowUp(env, env.accountId, lostCustomer.id, {
      followUpAt: '2026-12-10T02:00:00.000Z',
      method: 'phone',
      content: '流失客户跟进',
      nextFollowUpDate: '2026-12-15',
    });
    updateCustomer(env, env.accountId, lostCustomer.id, {
      stage: 'lost',
      lostReason: '无需求',
    });
    const archivedCustomer = createCustomer(env, env.accountId, { name: '归档提醒客户' });
    createFollowUp(env, env.accountId, archivedCustomer.id, {
      followUpAt: '2026-12-17T02:00:00.000Z',
      method: 'phone',
      content: '归档前跟进',
      nextFollowUpDate: '2026-12-18',
    });
    archiveCustomer(env, env.accountId, archivedCustomer.id);

    const deal = createDeal(env, env.accountId, {
      customerId: todayCustomer.id,
      name: '提醒成交单',
      dealDate: '2026-12-01',
      amountCents: 10500,
      plans: [
        { amountCents: 500, dueDate: '2026-12-09' },
        { amountCents: 1000, dueDate: '2026-12-17' },
        { amountCents: 2000, dueDate: '2026-12-18' },
        { amountCents: 3000, dueDate: '2026-12-25' },
        { amountCents: 4000, dueDate: '2026-12-26' },
      ],
    });
    createPayment(env, env.accountId, {
      dealId: deal.id,
      paymentDate: '2026-12-18',
      amountCents: 500,
      method: 'cash',
    });

    const pending1 = createExpense(env, env.accountId, {
      expenseDate: '2026-12-10',
      category: 'travel',
      amountCents: 1000,
      description: '待报销1',
    });
    const pending2 = createExpense(env, env.accountId, {
      expenseDate: '2026-12-12',
      category: 'gift',
      amountCents: 2500,
      description: '待报销2',
    });
    createExpense(env, env.accountId, {
      expenseDate: '2026-12-12',
      category: 'gift',
      amountCents: 500,
      description: '已报销不计入',
      payer: 'personal_advance',
      reimbursementStatus: 'reimbursed',
    });
    createExpense(env, env.accountId, {
      expenseDate: '2026-12-12',
      category: 'gift',
      amountCents: 800,
      description: '公司直付不计入',
      payer: 'company_direct',
    });
    const voidedPending = createExpense(env, env.accountId, {
      expenseDate: '2026-12-12',
      category: 'gift',
      amountCents: 700,
      description: '作废待报销不计入',
    });
    voidExpense(env, env.accountId, voidedPending.id);

    const reminders = getDashboardReminders(env, env.accountId);
    expect(reminders.todayFollowUps.map((item) => item.customerId)).toEqual([todayCustomer.id]);
    expect(reminders.overdueFollowUps).toHaveLength(1);
    expect(reminders.overdueFollowUps[0]).toMatchObject({
      customerId: overdueCustomer.id,
      overdueDays: 3,
      nextFollowUpDate: '2026-12-15',
    });
    expect(
      reminders.upcomingPayments.map((item) => [
        item.dueDate,
        item.outstandingCents,
        item.daysUntilDue,
      ]),
    ).toEqual([
      ['2026-12-18', 2000, 0],
      ['2026-12-25', 3000, 7],
    ]);
    expect(reminders.upcomingPayments[0]).toMatchObject({
      customerId: todayCustomer.id,
      customerName: '今日跟进客户',
      dealId: deal.id,
      dealName: '提醒成交单',
    });
    expect(
      reminders.overduePayments.map((item) => [
        item.dueDate,
        item.outstandingCents,
        item.overdueDays,
      ]),
    ).toEqual([['2026-12-17', 1000, 1]]);
    expect(reminders.pendingReimbursements.totalCents).toBe(3500);
    expect(
      reminders.pendingReimbursements.items.map((item) => item.id).sort((a, b) => a - b),
    ).toEqual([pending1.id, pending2.id].sort((a, b) => a - b));
  });

  it('首页提醒空状态返回空列表与 0 金额', () => {
    expect(getDashboardReminders(env, env.accountId)).toEqual({
      todayFollowUps: [],
      overdueFollowUps: [],
      upcomingPayments: [],
      overduePayments: [],
      pendingReimbursements: { totalCents: 0, items: [] },
    });
  });
});
