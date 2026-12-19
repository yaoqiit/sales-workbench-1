import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppError } from '../../errors';
import { createContact, deleteContact, getContact, listContacts, updateContact } from '../contacts';
import {
  archiveCustomer,
  createCustomer,
  getCustomer,
  getCustomerArchiveCheck,
  getCustomerTags,
  restoreCustomer,
  updateCustomer,
} from '../customers';
import { getDashboardReminders } from '../dashboard';
import {
  createDeal,
  getDealById,
  getDealDetail,
  getDealLedger,
  updateDeal,
  updateDealPlans,
  voidDeal,
} from '../deals';
import {
  createExpense,
  getExpense,
  listPendingReimbursements,
  restoreExpense,
  updateExpense,
  voidExpense,
} from '../expenses';
import {
  createFollowUp,
  deleteFollowUp,
  getFollowUp,
  listFollowUps,
  updateFollowUp,
} from '../followUps';
import {
  createPayment,
  getPayment,
  listPaymentsByDeal,
  restorePayment,
  updatePayment,
  voidPayment,
} from '../payments';
import {
  getCustomerCumulativeMetrics,
  getDealCumulativeMetrics,
  getMonthlyOverview,
} from '../stats';
import { createTag, deleteTag, listTags, renameTag, setCustomerTags } from '../tags';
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

describe('多账号数据隔离与越权访问', () => {
  it('账号 B 无法读取或写入账号 A 的全部业务数据，列表与统计互不串数据', () => {
    const accountB = env.createAccount('account-b');

    const tagA = createTag(env, env.accountId, { name: '重点客户' });
    const customerA = createCustomer(env, env.accountId, {
      name: 'A 客户',
      tagIds: [tagA.id],
    });
    const contactA = createContact(env, env.accountId, customerA.id, { name: 'A 联系人' });
    const followA = createFollowUp(env, env.accountId, customerA.id, {
      followUpAt: '2026-12-18T01:00:00.000Z',
      method: 'phone',
      content: 'A 跟进内容',
      nextFollowUpDate: '2026-12-18',
    });
    const dealA = createDeal(env, env.accountId, {
      customerId: customerA.id,
      name: 'A 成交单',
      dealDate: '2026-12-10',
      amountCents: 10000,
      plans: [{ amountCents: 10000, dueDate: '2026-12-15' }],
    });
    const paymentA = createPayment(env, env.accountId, {
      dealId: dealA.id,
      paymentDate: '2026-12-12',
      amountCents: 2000,
      method: 'cash',
    });
    const expenseA = createExpense(env, env.accountId, {
      expenseDate: '2026-12-18',
      category: 'gift',
      amountCents: 500,
      description: 'A 费用',
      customerId: customerA.id,
      dealId: dealA.id,
    });

    const tagB = createTag(env, accountB, { name: '重点客户' });
    const customerB = createCustomer(env, accountB, { name: 'B 客户', tagIds: [tagB.id] });
    const contactB = createContact(env, accountB, customerB.id, { name: 'B 联系人' });
    const followB = createFollowUp(env, accountB, customerB.id, {
      followUpAt: '2026-12-18T01:00:00.000Z',
      method: 'email',
      content: 'B 跟进内容',
      nextFollowUpDate: '2026-12-18',
    });
    const expenseB = createExpense(env, accountB, {
      expenseDate: '2026-12-18',
      category: 'travel',
      amountCents: 300,
      description: 'B 费用',
      customerId: customerB.id,
    });

    // 标签
    expect(listTags(env, accountB).map((tag) => tag.id)).toEqual([tagB.id]);
    expect(listTags(env, env.accountId).map((tag) => tag.id)).toEqual([tagA.id]);
    expectError(() => renameTag(env, accountB, tagA.id, { name: '越权改名' }), 'NOT_FOUND');
    expectError(() => deleteTag(env, accountB, tagA.id), 'NOT_FOUND');
    expectError(() => getCustomerTags(env, accountB, customerA.id), 'NOT_FOUND');
    expectError(() => setCustomerTags(env, accountB, customerA.id, [tagB.id]), 'NOT_FOUND');

    // 客户
    expectError(() => getCustomer(env, accountB, customerA.id), 'NOT_FOUND');
    expectError(
      () => updateCustomer(env, accountB, customerA.id, { name: '越权改名' }),
      'NOT_FOUND',
    );
    expectError(() => archiveCustomer(env, accountB, customerA.id), 'NOT_FOUND');
    expectError(() => restoreCustomer(env, accountB, customerA.id), 'NOT_FOUND');
    expectError(() => getCustomerArchiveCheck(env, accountB, customerA.id), 'NOT_FOUND');

    // 联系人
    expect(listContacts(env, env.accountId, customerA.id).map((item) => item.id)).toEqual([
      contactA.id,
    ]);
    expect(listContacts(env, accountB, customerB.id).map((item) => item.id)).toEqual([contactB.id]);
    expectError(() => listContacts(env, accountB, customerA.id), 'NOT_FOUND');
    expectError(
      () => createContact(env, accountB, customerA.id, { name: '越权联系人' }),
      'NOT_FOUND',
    );
    expectError(() => getContact(env, accountB, contactA.id), 'NOT_FOUND');
    expectError(() => updateContact(env, accountB, contactA.id, { name: '越权改名' }), 'NOT_FOUND');
    expectError(() => deleteContact(env, accountB, contactA.id), 'NOT_FOUND');

    // 跟进
    expect(listFollowUps(env, env.accountId, customerA.id).map((item) => item.id)).toEqual([
      followA.id,
    ]);
    expect(listFollowUps(env, accountB, customerB.id).map((item) => item.id)).toEqual([followB.id]);
    expectError(() => listFollowUps(env, accountB, customerA.id), 'NOT_FOUND');
    expectError(
      () =>
        createFollowUp(env, accountB, customerA.id, {
          followUpAt: '2026-12-18T01:00:00.000Z',
          method: 'phone',
          content: '越权跟进',
        }),
      'NOT_FOUND',
    );
    expectError(() => getFollowUp(env, accountB, followA.id), 'NOT_FOUND');
    expectError(
      () => updateFollowUp(env, accountB, followA.id, { content: '越权修改' }),
      'NOT_FOUND',
    );
    expectError(() => deleteFollowUp(env, accountB, followA.id), 'NOT_FOUND');

    // 成交单与回款计划
    expectError(() => getDealById(env, accountB, dealA.id), 'NOT_FOUND');
    expectError(() => getDealDetail(env, accountB, dealA.id), 'NOT_FOUND');
    expectError(() => getDealLedger(env, accountB, dealA.id), 'NOT_FOUND');
    expectError(() => updateDeal(env, accountB, dealA.id, { name: '越权成交' }), 'NOT_FOUND');
    expectError(
      () =>
        updateDealPlans(env, accountB, dealA.id, [{ amountCents: 10000, dueDate: '2026-12-20' }]),
      'NOT_FOUND',
    );
    expectError(() => voidDeal(env, accountB, dealA.id), 'NOT_FOUND');
    expectError(
      () =>
        createDeal(env, accountB, {
          customerId: customerA.id,
          name: '越权成交',
          dealDate: '2026-12-10',
          amountCents: 100,
        }),
      'NOT_FOUND',
    );
    expectError(() => getDealCumulativeMetrics(env, accountB, dealA.id), 'NOT_FOUND');

    // 回款
    expect(listPaymentsByDeal(env, env.accountId, dealA.id).map((item) => item.id)).toEqual([
      paymentA.id,
    ]);
    expectError(() => listPaymentsByDeal(env, accountB, dealA.id), 'NOT_FOUND');
    expectError(
      () =>
        createPayment(env, accountB, {
          dealId: dealA.id,
          paymentDate: '2026-12-12',
          amountCents: 1,
          method: 'cash',
        }),
      'NOT_FOUND',
    );
    expectError(() => getPayment(env, accountB, paymentA.id), 'NOT_FOUND');
    expectError(() => updatePayment(env, accountB, paymentA.id, { remark: '越权' }), 'NOT_FOUND');
    expectError(() => voidPayment(env, accountB, paymentA.id), 'NOT_FOUND');
    expectError(() => restorePayment(env, accountB, paymentA.id), 'NOT_FOUND');

    // 费用
    expect(listPendingReimbursements(env, env.accountId).map((item) => item.id)).toEqual([
      expenseA.id,
    ]);
    expect(listPendingReimbursements(env, accountB).map((item) => item.id)).toEqual([expenseB.id]);
    expectError(() => getExpense(env, accountB, expenseA.id), 'NOT_FOUND');
    expectError(
      () => updateExpense(env, accountB, expenseA.id, { description: '越权' }),
      'NOT_FOUND',
    );
    expectError(() => voidExpense(env, accountB, expenseA.id), 'NOT_FOUND');
    expectError(() => restoreExpense(env, accountB, expenseA.id), 'NOT_FOUND');
    expectError(
      () =>
        createExpense(env, accountB, {
          expenseDate: '2026-12-18',
          category: 'other',
          amountCents: 100,
          description: '越权费用',
          customerId: customerA.id,
        }),
      'NOT_FOUND',
    );
    expectError(
      () =>
        createExpense(env, accountB, {
          expenseDate: '2026-12-18',
          category: 'other',
          amountCents: 100,
          description: '越权费用',
          dealId: dealA.id,
        }),
      'NOT_FOUND',
    );

    // 统计与工作台
    expectError(() => getCustomerCumulativeMetrics(env, accountB, customerA.id), 'NOT_FOUND');
    const overviewB = getMonthlyOverview(env, accountB, '2026-12');
    expect(overviewB).toMatchObject({
      newCustomersCount: 1,
      followUpCount: 1,
      dealAmountCents: 0,
      paymentAmountCents: 0,
      receivableBalanceCents: 0,
      overdueAmountCents: 0,
      expenseAmountCents: 300,
    });
    const overviewA = getMonthlyOverview(env, env.accountId, '2026-12');
    expect(overviewA).toMatchObject({
      newCustomersCount: 1,
      followUpCount: 1,
      dealAmountCents: 10000,
      paymentAmountCents: 2000,
      receivableBalanceCents: 8000,
      overdueAmountCents: 8000,
      expenseAmountCents: 500,
    });

    const remindersB = getDashboardReminders(env, accountB);
    expect(remindersB.todayFollowUps.map((item) => item.customerId)).toEqual([customerB.id]);
    expect(remindersB.overduePayments).toEqual([]);
    expect(remindersB.pendingReimbursements.items.map((item) => item.id)).toEqual([expenseB.id]);
    const remindersA = getDashboardReminders(env, env.accountId);
    expect(remindersA.todayFollowUps.map((item) => item.customerId)).toEqual([customerA.id]);
    expect(remindersA.overduePayments.map((item) => item.dealId)).toEqual([dealA.id]);
    expect(remindersA.pendingReimbursements.items.map((item) => item.id)).toEqual([expenseA.id]);

    // A 的数据在全部越权尝试后保持原样
    expect(getCustomer(env, env.accountId, customerA.id).name).toBe('A 客户');
    expect(getContact(env, env.accountId, contactA.id).name).toBe('A 联系人');
    expect(getFollowUp(env, env.accountId, followA.id).content).toBe('A 跟进内容');
    expect(getDealById(env, env.accountId, dealA.id)).toMatchObject({
      name: 'A 成交单',
      status: 'active',
    });
    expect(getPayment(env, env.accountId, paymentA.id)).toMatchObject({
      remark: '',
      status: 'active',
    });
    expect(getExpense(env, env.accountId, expenseA.id).status).toBe('active');
    expect(listTags(env, env.accountId)[0]?.name).toBe('重点客户');
  });
});
