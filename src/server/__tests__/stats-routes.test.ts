import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  ApiResponse,
  CustomerListData,
  DealCustomerListData,
  PaymentPlanReminderData,
  StatsReportData,
} from '../../shared/api';
import type { Account } from '../../shared/domain';
import { buildApp } from '../app';
import { createAccountWithPassword } from '../services/auth';
import { createCustomer } from '../services/customers';
import { createDeal } from '../services/deals';
import { createExpense } from '../services/expenses';
import { createPayment } from '../services/payments';
import type { TestEnv } from '../services/__tests__/helpers';
import { closeTestEnv, createTestEnv } from '../services/__tests__/helpers';

const PASSWORD = 'StrongPass123';

let env: TestEnv;
let app: FastifyInstance;
let alice: Account;
let aliceCookie: string;
let bobCookie: string;

function getSessionCookie(headers: Record<string, unknown>): string {
  const raw = headers['set-cookie'];
  const first = Array.isArray(raw) ? String(raw[0] ?? '') : raw === undefined ? '' : String(raw);
  return first.split(';')[0] ?? '';
}

async function login(username: string): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password: PASSWORD },
  });
  expect(response.statusCode).toBe(200);
  return getSessionCookie(response.headers as Record<string, unknown>);
}

function createAliceData(customerAId: number) {
  const deal = createDeal(env, alice.id, {
    customerId: customerAId,
    name: 'A成交单',
    dealDate: '2026-12-01',
    amountCents: 100000,
    plans: [
      { amountCents: 40000, dueDate: '2026-12-10' },
      { amountCents: 60000, dueDate: '2026-12-25' },
    ],
  });
  createPayment(env, alice.id, {
    dealId: deal.id,
    paymentDate: '2026-12-12',
    amountCents: 15000,
    method: 'bank_transfer',
  });
  createExpense(env, alice.id, {
    expenseDate: '2026-12-11',
    category: 'travel',
    amountCents: 1000,
    description: 'A客户差旅',
    customerId: customerAId,
  });
}

beforeEach(async () => {
  env = createTestEnv();
  app = await buildApp({ db: env.db, clock: env.clock, clientDistDir: null });
  alice = await createAccountWithPassword(env, { username: 'alice', password: PASSWORD });
  await createAccountWithPassword(env, { username: 'bob', password: PASSWORD });
  aliceCookie = await login('alice');
  bobCookie = await login('bob');
});

afterEach(async () => {
  await app.close();
  closeTestEnv(env);
});

describe('统计报表接口', () => {
  it('未登录返回 401；月份或周期参数不合法返回 400', async () => {
    const unauthorized = await app.inject({ method: 'GET', url: '/api/stats/report' });
    expect(unauthorized.statusCode).toBe(401);
    expect(unauthorized.json()).toEqual({
      ok: false,
      error: { code: 'UNAUTHENTICATED', message: '请先登录' },
    });

    const badMonth = await app.inject({
      method: 'GET',
      url: '/api/stats/report?month=2026-13',
      headers: { cookie: aliceCookie },
    });
    expect(badMonth.statusCode).toBe(400);
    expect(badMonth.json()).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_ERROR' },
    });

    const badPeriod = await app.inject({
      method: 'GET',
      url: '/api/stats/report?month=2026-12&period=week',
      headers: { cookie: aliceCookie },
    });
    expect(badPeriod.statusCode).toBe(400);
    expect(badPeriod.json()).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_ERROR' },
    });
  });

  it('返回统计页全部数据，并与已成交客户列表、客户与回款提醒接口逐项一致', async () => {
    const customerA = createCustomer(env, alice.id, { name: 'A客户' });
    createCustomer(env, alice.id, { name: 'C跟进客户', stage: 'following' });
    createAliceData(customerA.id);

    const reportRes = await app.inject({
      method: 'GET',
      url: '/api/stats/report?month=2026-12&period=all',
      headers: { cookie: aliceCookie },
    });
    expect(reportRes.statusCode).toBe(200);
    expect(reportRes.headers['cache-control']).toBe('no-store');
    const body = reportRes.json() as ApiResponse<StatsReportData>;
    if (!body.ok) {
      throw new Error('统计接口应返回成功');
    }
    const report = body.data;
    expect(report.month).toBe('2026-12');
    expect(report.overview).toEqual({
      month: '2026-12',
      newCustomersCount: 2,
      followUpCount: 0,
      dealAmountCents: 100000,
      paymentAmountCents: 15000,
      receivableBalanceCents: 85000,
      overdueAmountCents: 25000,
      expenseAmountCents: 1000,
      netContributionCents: 14000,
    });
    expect(report.expenseCategories.totalCents).toBe(report.overview.expenseAmountCents);
    expect(report.expenseCategories.items.find((item) => item.category === 'travel')).toEqual({
      category: 'travel',
      amountCents: 1000,
    });
    expect(report.customerStages.total).toBe(
      report.customerStages.items.reduce((sum, item) => sum + item.count, 0),
    );
    expect(report.customerContributions).toEqual({
      period: 'all',
      month: null,
      items: [
        {
          customerId: customerA.id,
          customerName: 'A客户',
          paidCents: 15000,
          associatedExpenseCents: 1000,
          netContributionCents: 14000,
        },
      ],
    });
    expect(report.paymentDue.today).toBe('2026-12-18');
    expect(report.paymentDue.overdue.count).toBe(1);
    expect(report.paymentDue.overdue.amountCents).toBe(25000);
    expect(report.paymentDue.overdue.items[0]).toMatchObject({
      customerId: customerA.id,
      customerName: 'A客户',
      dealName: 'A成交单',
      dueDate: '2026-12-10',
      outstandingCents: 25000,
      overdueDays: 8,
    });
    expect(report.paymentDue.dueIn7Days.count).toBe(1);
    expect(report.paymentDue.dueIn7Days.amountCents).toBe(60000);
    expect(report.paymentDue.dueIn7Days.items[0]).toMatchObject({
      dueDate: '2026-12-25',
      outstandingCents: 60000,
      daysUntilDue: 7,
    });
    expect(report.paymentDue.dueIn8To30Days).toEqual({ amountCents: 0, count: 0, items: [] });
    expect(report.paymentDue.overdue.amountCents).toBe(report.overview.overdueAmountCents);

    const dealCustomersRes = await app.inject({
      method: 'GET',
      url: '/api/deals/customers?pageSize=100',
      headers: { cookie: aliceCookie },
    });
    expect(dealCustomersRes.statusCode).toBe(200);
    const dealCustomers = dealCustomersRes.json() as ApiResponse<DealCustomerListData>;
    if (!dealCustomers.ok) {
      throw new Error('成交客户接口应返回成功');
    }
    expect(dealCustomers.data.total).toBe(report.customerContributions.items.length);
    const listItem = dealCustomers.data.items[0];
    const rankingItem = report.customerContributions.items[0];
    expect(listItem).toBeDefined();
    expect(rankingItem).toBeDefined();
    expect(rankingItem).toMatchObject({
      customerId: listItem?.customerId,
      customerName: listItem?.customerName,
      paidCents: listItem?.totalPaidCents,
      associatedExpenseCents: listItem?.associatedExpenseCents,
      netContributionCents: listItem?.netContributionCents,
    });

    const customersRes = await app.inject({
      method: 'GET',
      url: '/api/customers?pageSize=100',
      headers: { cookie: aliceCookie },
    });
    const customers = customersRes.json() as ApiResponse<CustomerListData>;
    if (!customers.ok) {
      throw new Error('客户列表接口应返回成功');
    }
    expect(report.customerStages.total).toBe(customers.data.total);

    const overdueRes = await app.inject({
      method: 'GET',
      url: '/api/payments/reminders/overdue',
      headers: { cookie: aliceCookie },
    });
    const overdue = overdueRes.json() as ApiResponse<PaymentPlanReminderData[]>;
    if (!overdue.ok) {
      throw new Error('逾期提醒接口应返回成功');
    }
    expect(overdue.data).toEqual(report.paymentDue.overdue.items);

    const upcomingRes = await app.inject({
      method: 'GET',
      url: '/api/payments/reminders/upcoming?days=7',
      headers: { cookie: aliceCookie },
    });
    const upcoming = upcomingRes.json() as ApiResponse<PaymentPlanReminderData[]>;
    if (!upcoming.ok) {
      throw new Error('近 7 天提醒接口应返回成功');
    }
    expect(upcoming.data).toEqual(report.paymentDue.dueIn7Days.items);
  });

  it('支持按月份切换与按月份贡献口径，默认当前月份，账号间数据隔离', async () => {
    const customerA = createCustomer(env, alice.id, { name: 'A客户' });
    createAliceData(customerA.id);

    const defaultRes = await app.inject({
      method: 'GET',
      url: '/api/stats/report',
      headers: { cookie: aliceCookie },
    });
    expect(defaultRes.statusCode).toBe(200);
    const defaultBody = defaultRes.json() as ApiResponse<StatsReportData>;
    if (!defaultBody.ok) {
      throw new Error('统计接口应返回成功');
    }
    expect(defaultBody.data.month).toBe('2026-12');
    expect(defaultBody.data.customerContributions.period).toBe('all');

    const monthRes = await app.inject({
      method: 'GET',
      url: '/api/stats/report?month=2026-12&period=month',
      headers: { cookie: aliceCookie },
    });
    const monthBody = monthRes.json() as ApiResponse<StatsReportData>;
    if (!monthBody.ok) {
      throw new Error('统计接口应返回成功');
    }
    expect(monthBody.data.customerContributions).toEqual({
      period: 'month',
      month: '2026-12',
      items: [
        {
          customerId: customerA.id,
          customerName: 'A客户',
          paidCents: 15000,
          associatedExpenseCents: 1000,
          netContributionCents: 14000,
        },
      ],
    });

    const novemberRes = await app.inject({
      method: 'GET',
      url: '/api/stats/report?month=2026-11',
      headers: { cookie: aliceCookie },
    });
    const novemberBody = novemberRes.json() as ApiResponse<StatsReportData>;
    if (!novemberBody.ok) {
      throw new Error('统计接口应返回成功');
    }
    expect(novemberBody.data.month).toBe('2026-11');
    expect(novemberBody.data.overview).toMatchObject({
      newCustomersCount: 0,
      dealAmountCents: 0,
      paymentAmountCents: 0,
      expenseAmountCents: 0,
      receivableBalanceCents: 85000,
      overdueAmountCents: 25000,
    });
    expect(novemberBody.data.expenseCategories.totalCents).toBe(0);
    expect(novemberBody.data.customerContributions.period).toBe('all');
    expect(novemberBody.data.customerContributions.items).toEqual(
      defaultBody.data.customerContributions.items,
    );

    const bobRes = await app.inject({
      method: 'GET',
      url: '/api/stats/report?month=2026-12',
      headers: { cookie: bobCookie },
    });
    expect(bobRes.statusCode).toBe(200);
    const bobBody = bobRes.json() as ApiResponse<StatsReportData>;
    if (!bobBody.ok) {
      throw new Error('统计接口应返回成功');
    }
    expect(bobBody.data.overview).toMatchObject({
      newCustomersCount: 0,
      dealAmountCents: 0,
      paymentAmountCents: 0,
      receivableBalanceCents: 0,
      overdueAmountCents: 0,
      expenseAmountCents: 0,
      netContributionCents: 0,
    });
    expect(bobBody.data.customerStages.total).toBe(0);
    expect(bobBody.data.expenseCategories.totalCents).toBe(0);
    expect(bobBody.data.customerContributions.items).toEqual([]);
    expect(bobBody.data.paymentDue).toEqual({
      today: '2026-12-18',
      overdue: { amountCents: 0, count: 0, items: [] },
      dueIn7Days: { amountCents: 0, count: 0, items: [] },
      dueIn8To30Days: { amountCents: 0, count: 0, items: [] },
    });
  });
});
