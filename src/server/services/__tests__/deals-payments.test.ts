import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppError } from '../../errors';
import { createCustomer, getCustomer } from '../customers';
import { listDealCustomers } from '../dealQueries';
import {
  createDeal,
  getDealById,
  getDealDetail,
  updateDeal,
  updateDealPlans,
  voidDeal,
} from '../deals';
import { createExpense, getExpense } from '../expenses';
import {
  createPayment,
  getPayment,
  listPaymentsByDeal,
  restorePayment,
  updatePayment,
  voidPayment,
} from '../payments';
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

describe('成交单规则（DEAL-R2 / DEAL-R3 / DEAL-R4 / 作废）', () => {
  it('创建成交单默认生成一期计划，计划合计必须等于成交金额，计划到期日允许早于成交日期', () => {
    const customer = createCustomer(env, env.accountId, { name: '甲公司' });
    const deal = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '年度采购',
      dealDate: '2026-12-18',
      amountCents: 100000,
    });
    expect(getCustomer(env, env.accountId, customer.id).stage).toBe('won');

    const detail = getDealDetail(env, env.accountId, deal.id);
    expect(detail.deal.amountCents).toBe(100000);
    expect(detail.expectedSettleDate).toBe('2026-12-18');
    expect(detail.ledger.plans).toHaveLength(1);
    expect(detail.ledger.plans[0]).toMatchObject({
      index: 1,
      displayName: '第 1 期',
      amountCents: 100000,
      dueDate: '2026-12-18',
      status: 'unpaid',
      allocatedCents: 0,
      outstandingCents: 100000,
    });
    expect(detail.ledger.status).toBe('unpaid');

    const countDeals = () => {
      const row = env.db.prepare('SELECT COUNT(*) AS total FROM deals').get() as unknown as {
        total: number;
      };
      return Number(row.total);
    };
    const beforeCount = countDeals();
    const mismatch = expectError(
      () =>
        createDeal(env, env.accountId, {
          customerId: customer.id,
          name: '金额错配',
          dealDate: '2026-12-10',
          amountCents: 100000,
          plans: [
            { amountCents: 60000, dueDate: '2026-12-10' },
            { amountCents: 30000, dueDate: '2027-01-10' },
          ],
        }),
      'VALIDATION_ERROR',
    );
    expect(mismatch.message).toContain('必须等于成交金额');
    expect(mismatch.details).toMatchObject({
      planTotalCents: 90000,
      dealAmountCents: 100000,
    });
    expect(countDeals()).toBe(beforeCount);

    const emptyPlans = expectError(
      () =>
        createDeal(env, env.accountId, {
          customerId: customer.id,
          name: '空计划',
          dealDate: '2026-12-10',
          amountCents: 100000,
          plans: [],
        }),
      'VALIDATION_ERROR',
    );
    expect(emptyPlans.message).toContain('至少需要一条回款计划');

    const zeroPlan = expectError(
      () =>
        createDeal(env, env.accountId, {
          customerId: customer.id,
          name: '零金额计划',
          dealDate: '2026-12-10',
          amountCents: 100000,
          plans: [{ amountCents: 0, dueDate: '2026-12-10' }],
        }),
      'VALIDATION_ERROR',
    );
    expect(zeroPlan.message).toContain('第 1 期计划金额必须大于 0');

    const badDate = expectError(
      () =>
        createDeal(env, env.accountId, {
          customerId: customer.id,
          name: '非法到期日',
          dealDate: '2026-12-10',
          amountCents: 100000,
          plans: [{ amountCents: 100000, dueDate: '2027-02-30' }],
        }),
      'VALIDATION_ERROR',
    );
    expect(badDate.message).toContain('到期日');

    const prePaid = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '先款后货',
      dealDate: '2026-12-10',
      amountCents: 50000,
      plans: [{ amountCents: 50000, dueDate: '2026-11-01', name: '预付款' }],
    });
    const preDetail = getDealDetail(env, env.accountId, prePaid.id);
    expect(preDetail.expectedSettleDate).toBe('2026-11-01');
    expect(preDetail.ledger.plans[0]).toMatchObject({
      displayName: '预付款',
      dueDate: '2026-11-01',
      status: 'overdue',
      overdueDays: 47,
    });
  });

  it('DEAL-R4：修改成交金额必须同步调整计划合计，且不得小于累计已回款', () => {
    const customer = createCustomer(env, env.accountId, { name: '乙公司' });
    const deal = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '设备采购',
      dealDate: '2026-12-10',
      amountCents: 100000,
      plans: [
        { amountCents: 60000, dueDate: '2026-12-10' },
        { amountCents: 40000, dueDate: '2027-01-10' },
      ],
    });

    const unbalanced = expectError(
      () => updateDeal(env, env.accountId, deal.id, { amountCents: 120000 }),
      'VALIDATION_ERROR',
    );
    expect(unbalanced.message).toContain('同步调整回款计划');
    expect(getDealById(env, env.accountId, deal.id).amountCents).toBe(100000);

    const updated = updateDeal(env, env.accountId, deal.id, {
      amountCents: 120000,
      plans: [
        { amountCents: 60000, dueDate: '2026-12-10' },
        { amountCents: 60000, dueDate: '2027-01-10' },
      ],
    });
    expect(updated.amountCents).toBe(120000);
    expect(
      getDealDetail(env, env.accountId, deal.id).ledger.plans.map((item) => item.amountCents),
    ).toEqual([60000, 60000]);

    expectError(
      () =>
        updateDealPlans(env, env.accountId, deal.id, [
          { amountCents: 100000, dueDate: '2026-12-10' },
        ]),
      'VALIDATION_ERROR',
    );
    updateDealPlans(env, env.accountId, deal.id, [
      { amountCents: 70000, dueDate: '2026-12-20' },
      { amountCents: 50000, dueDate: '2027-01-20' },
    ]);
    expect(
      getDealDetail(env, env.accountId, deal.id).ledger.plans.map((item) => item.dueDate),
    ).toEqual(['2026-12-20', '2027-01-20']);

    createPayment(env, env.accountId, {
      dealId: deal.id,
      paymentDate: '2026-12-18',
      amountCents: 50000,
      method: 'bank_transfer',
    });

    const belowPaid = expectError(
      () =>
        updateDeal(env, env.accountId, deal.id, {
          amountCents: 40000,
          plans: [{ amountCents: 40000, dueDate: '2026-12-20' }],
        }),
      'DEAL_AMOUNT_BELOW_PAID',
    );
    expect(belowPaid.message).toContain('累计已回款金额 500.00 元');
    expect(getDealById(env, env.accountId, deal.id).amountCents).toBe(120000);

    updateDeal(env, env.accountId, deal.id, {
      amountCents: 50000,
      plans: [{ amountCents: 50000, dueDate: '2026-12-20' }],
    });
    const settled = getDealDetail(env, env.accountId, deal.id);
    expect(settled.ledger).toMatchObject({
      totalPaidCents: 50000,
      outstandingCents: 0,
      status: 'settled',
    });
    expect(settled.ledger.plans[0]).toMatchObject({ allocatedCents: 50000, status: 'settled' });

    const futureDate = expectError(
      () => updateDeal(env, env.accountId, deal.id, { dealDate: '2026-12-19' }),
      'VALIDATION_ERROR',
    );
    expect(futureDate.message).toContain('成交日期不得晚于今天');

    updateDeal(env, env.accountId, deal.id, { dealDate: '2026-12-01' });
    expect(getDealDetail(env, env.accountId, deal.id).ledger.plans[0]?.dueDate).toBe('2026-12-20');
  });

  it('作废成交单：存在生效回款禁止作废；无生效回款需按规则回退客户阶段并解除费用关联', () => {
    const customer = createCustomer(env, env.accountId, { name: '丙公司' });
    const deal = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '首单',
      dealDate: '2026-12-10',
      amountCents: 100000,
      plans: [{ amountCents: 100000, dueDate: '2026-12-20' }],
    });
    const expense = createExpense(env, env.accountId, {
      expenseDate: '2026-12-10',
      category: 'gift',
      amountCents: 500,
      description: '客户礼品',
      customerId: customer.id,
      dealId: deal.id,
    });
    const payment = createPayment(env, env.accountId, {
      dealId: deal.id,
      paymentDate: '2026-12-12',
      amountCents: 10000,
      method: 'bank_transfer',
    });

    const hasPayments = expectError(
      () => voidDeal(env, env.accountId, deal.id),
      'DEAL_HAS_ACTIVE_PAYMENTS',
    );
    expect(hasPayments.details).toMatchObject({ activePaymentCount: 1 });
    expect(getDealById(env, env.accountId, deal.id).status).toBe('active');

    voidPayment(env, env.accountId, payment.id);

    const needFallback = expectError(
      () => voidDeal(env, env.accountId, deal.id),
      'FALLBACK_STAGE_REQUIRED',
    );
    expect(needFallback.details).toEqual({ allowedStages: ['following', 'paused', 'lost'] });
    expect(getDealById(env, env.accountId, deal.id).status).toBe('active');

    const invalidFallback = expectError(
      () => voidDeal(env, env.accountId, deal.id, { fallbackStage: 'potential' as never }),
      'VALIDATION_ERROR',
    );
    expect(invalidFallback.message).toContain('回退阶段');
    expect(getDealById(env, env.accountId, deal.id).status).toBe('active');

    expectError(
      () => voidDeal(env, env.accountId, deal.id, { fallbackStage: 'lost' }),
      'VALIDATION_ERROR',
    );
    expectError(
      () =>
        voidDeal(env, env.accountId, deal.id, {
          fallbackStage: 'lost',
          fallbackLostReason: '   ',
        }),
      'VALIDATION_ERROR',
    );

    const result = voidDeal(env, env.accountId, deal.id, {
      fallbackStage: 'lost',
      fallbackLostReason: '客户取消预算',
    });
    expect(result.deal.status).toBe('voided');
    expect(result.deal.voidedAt).not.toBeNull();
    expect(result.customer.stage).toBe('lost');
    expect(result.customer.lostReason).toBe('客户取消预算');
    expect(result.unlinkedExpenseCount).toBe(1);

    const expenseAfter = getExpense(env, env.accountId, expense.id);
    expect(expenseAfter.dealId).toBeNull();
    expect(expenseAfter.customerId).toBe(customer.id);
    expect(expenseAfter.status).toBe('active');

    expectError(() => voidDeal(env, env.accountId, deal.id), 'DEAL_ALREADY_VOIDED');
    expectError(
      () =>
        createPayment(env, env.accountId, {
          dealId: deal.id,
          paymentDate: '2026-12-18',
          amountCents: 100,
          method: 'cash',
        }),
      'DEAL_VOIDED',
    );
    expectError(() => restorePayment(env, env.accountId, payment.id), 'DEAL_VOIDED');
    expectError(() => updateDeal(env, env.accountId, deal.id, { name: '改名' }), 'DEAL_VOIDED');
    expectError(
      () =>
        updateDealPlans(env, env.accountId, deal.id, [{ amountCents: 1, dueDate: '2026-12-20' }]),
      'DEAL_VOIDED',
    );

    // 流失客户重新创建成交单后恢复已成交并清空流失原因
    const newDeal = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '新单',
      dealDate: '2026-12-15',
      amountCents: 50000,
    });
    const reactivated = getCustomer(env, env.accountId, customer.id);
    expect(reactivated.stage).toBe('won');
    expect(reactivated.lostReason).toBeNull();

    // 存在其他生效成交单时，作废其中一张无需回退阶段
    const thirdDeal = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '第三单',
      dealDate: '2026-12-16',
      amountCents: 20000,
    });
    voidDeal(env, env.accountId, newDeal.id);
    expect(getCustomer(env, env.accountId, customer.id).stage).toBe('won');
    expect(getDealById(env, env.accountId, thirdDeal.id).status).toBe('active');
  });
});

describe('已成交客户列表筛选（DEAL-04）', () => {
  it('成交日期范围必须由同一张成交单同时满足起止日期', () => {
    const customer = createCustomer(env, env.accountId, { name: '跨月成交客户' });
    createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '一月成交单',
      dealDate: '2026-01-10',
      amountCents: 10000,
    });
    createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '三月成交单',
      dealDate: '2026-03-10',
      amountCents: 20000,
    });

    expect(
      listDealCustomers(env, env.accountId, {
        dealDateFrom: '2026-02-01',
        dealDateTo: '2026-02-28',
      }).total,
    ).toBe(0);
    expect(
      listDealCustomers(env, env.accountId, {
        dealDateFrom: '2026-01-01',
        dealDateTo: '2026-01-31',
      }).total,
    ).toBe(1);
    expect(
      listDealCustomers(env, env.accountId, {
        dealDateFrom: '2026-01-01',
        dealDateTo: '2026-03-31',
      }).total,
    ).toBe(1);
    expect(
      listDealCustomers(env, env.accountId, {
        dealDateFrom: '2026-03-01',
      }).total,
    ).toBe(1);
  });
});

describe('回款规则（PAY-R1 ～ PAY-R8）', () => {
  it('PAY-R1/R3/R7：金额日期校验、回款上限、两位小数精度及作废单禁止登记', () => {
    const customer = createCustomer(env, env.accountId, { name: '丁公司' });
    const deal = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '服务合同',
      dealDate: '2026-12-10',
      amountCents: 10000,
      plans: [{ amountCents: 10000, dueDate: '2026-12-10' }],
    });

    expectError(
      () =>
        createPayment(env, env.accountId, {
          dealId: deal.id,
          paymentDate: '2026-12-19',
          amountCents: 100,
          method: 'cash',
        }),
      'VALIDATION_ERROR',
    );
    expectError(
      () =>
        createPayment(env, env.accountId, {
          dealId: deal.id,
          paymentDate: '2026-12-18',
          amountCents: 0,
          method: 'cash',
        }),
      'VALIDATION_ERROR',
    );
    expectError(
      () =>
        createPayment(env, env.accountId, {
          dealId: deal.id,
          paymentDate: '2026-12-18',
          amountCents: 1.5,
          method: 'cash',
        }),
      'VALIDATION_ERROR',
    );
    const tooLarge = expectError(
      () =>
        createPayment(env, env.accountId, {
          dealId: deal.id,
          paymentDate: '2026-12-18',
          amountCents: 10_000_000_000,
          method: 'cash',
        }),
      'VALIDATION_ERROR',
    );
    expect(tooLarge.message).toContain('不能超过 99,999,999.99 元');

    const over = expectError(
      () =>
        createPayment(env, env.accountId, {
          dealId: deal.id,
          paymentDate: '2026-12-18',
          amountCents: 10001,
          method: 'bank_transfer',
        }),
      'VALIDATION_ERROR',
    );
    expect(over.message).toBe('当前最多可登记回款 100.00 元');
    expect(over.details).toEqual({ field: 'amountCents', maxAmountCents: 10000 });

    const payment = createPayment(env, env.accountId, {
      dealId: deal.id,
      paymentDate: '2026-12-18',
      amountCents: 10000,
      method: 'bank_transfer',
      referenceNo: 'REF-001',
      remark: '尾款',
    });
    expect(payment).toMatchObject({
      amountCents: 10000,
      referenceNo: 'REF-001',
      remark: '尾款',
      status: 'active',
    });
    expect(payment.createdAt).toBe('2026-12-18T02:00:00.000Z');
    const detail = getDealDetail(env, env.accountId, deal.id);
    const planId = detail.ledger.plans[0]?.planId;
    expect(detail.ledger).toMatchObject({
      totalPaidCents: 10000,
      outstandingCents: 0,
      overdueCents: 0,
      status: 'settled',
    });
    expect(detail.ledger.payments[0]?.allocations).toEqual([
      { planId, planIndex: 1, amountCents: 10000 },
    ]);

    const zeroLeft = expectError(
      () =>
        createPayment(env, env.accountId, {
          dealId: deal.id,
          paymentDate: '2026-12-18',
          amountCents: 1,
          method: 'cash',
        }),
      'VALIDATION_ERROR',
    );
    expect(zeroLeft.message).toBe('当前最多可登记回款 0.00 元');
    expect(zeroLeft.details).toEqual({ field: 'amountCents', maxAmountCents: 0 });

    voidPayment(env, env.accountId, payment.id);
    voidDeal(env, env.accountId, deal.id, { fallbackStage: 'following' });

    expectError(
      () =>
        createPayment(env, env.accountId, {
          dealId: deal.id,
          paymentDate: '2026-12-18',
          amountCents: 1,
          method: 'cash',
        }),
      'DEAL_VOIDED',
    );

    // 两位小数精度
    const precisionDeal = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '精度测试',
      dealDate: '2026-12-15',
      amountCents: 30,
      plans: [
        { amountCents: 10, dueDate: '2026-12-10' },
        { amountCents: 10, dueDate: '2027-01-10' },
        { amountCents: 10, dueDate: '2027-02-10' },
      ],
    });
    createPayment(env, env.accountId, {
      dealId: precisionDeal.id,
      paymentDate: '2026-12-10',
      amountCents: 1,
      method: 'wechat',
    });
    createPayment(env, env.accountId, {
      dealId: precisionDeal.id,
      paymentDate: '2026-12-11',
      amountCents: 9,
      method: 'wechat',
    });
    createPayment(env, env.accountId, {
      dealId: precisionDeal.id,
      paymentDate: '2026-12-12',
      amountCents: 20,
      method: 'wechat',
    });
    const precisionDetail = getDealDetail(env, env.accountId, precisionDeal.id);
    expect(precisionDetail.ledger).toMatchObject({
      totalPaidCents: 30,
      totalAllocatedCents: 30,
      outstandingCents: 0,
      status: 'settled',
    });
    expect(precisionDetail.ledger.plans.map((item) => item.allocatedCents)).toEqual([10, 10, 10]);
    expect(precisionDetail.ledger.payments.map((item) => item.allocations)).toEqual([
      [{ planId: precisionDetail.ledger.plans[0]?.planId, planIndex: 1, amountCents: 1 }],
      [{ planId: precisionDetail.ledger.plans[0]?.planId, planIndex: 1, amountCents: 9 }],
      [
        { planId: precisionDetail.ledger.plans[1]?.planId, planIndex: 2, amountCents: 10 },
        { planId: precisionDetail.ledger.plans[2]?.planId, planIndex: 3, amountCents: 10 },
      ],
    ]);
  });

  it('PAY-R2/R3/R8：同日多笔按创建时间冲抵，补录历史回款后按回款日期重排并重算，到期日当天不算逾期', () => {
    const customer = createCustomer(env, env.accountId, { name: '戊公司' });
    const deal = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '分期合同',
      dealDate: '2026-12-01',
      amountCents: 3_000_000,
      plans: [
        { amountCents: 1_000_000, dueDate: '2026-12-10' },
        { amountCents: 1_000_000, dueDate: '2027-01-10' },
        { amountCents: 1_000_000, dueDate: '2027-02-10' },
      ],
    });
    const paymentA = createPayment(env, env.accountId, {
      dealId: deal.id,
      paymentDate: '2026-12-15',
      amountCents: 1_500_000,
      method: 'bank_transfer',
    });
    const firstDetail = getDealDetail(env, env.accountId, deal.id);
    expect(
      firstDetail.ledger.plans.map((item) => [
        item.index,
        item.allocatedCents,
        item.outstandingCents,
        item.status,
      ]),
    ).toEqual([
      [1, 1_000_000, 0, 'settled'],
      [2, 500_000, 500_000, 'partial'],
      [3, 0, 1_000_000, 'unpaid'],
    ]);
    expect(firstDetail.ledger).toMatchObject({
      totalPaidCents: 1_500_000,
      outstandingCents: 1_500_000,
      overdueCents: 0,
      status: 'partial',
    });
    expect(firstDetail.ledger.payments[0]?.allocations).toEqual([
      { planId: firstDetail.ledger.plans[0]?.planId, planIndex: 1, amountCents: 1_000_000 },
      { planId: firstDetail.ledger.plans[1]?.planId, planIndex: 2, amountCents: 500_000 },
    ]);
    expect(paymentA.paymentDate).toBe('2026-12-15');
    expect(paymentA.createdAt).toBe('2026-12-18T02:00:00.000Z');

    env.setNow('2026-12-18T03:00:00.000Z');
    const paymentB = createPayment(env, env.accountId, {
      dealId: deal.id,
      paymentDate: '2026-12-15',
      amountCents: 100_000,
      method: 'wechat',
    });
    const sameDayDetail = getDealDetail(env, env.accountId, deal.id);
    expect(sameDayDetail.ledger.payments.map((item) => item.paymentId)).toEqual([
      paymentA.id,
      paymentB.id,
    ]);
    expect(sameDayDetail.ledger.plans[1]?.allocatedCents).toBe(600_000);

    env.setNow('2026-12-18T04:00:00.000Z');
    const backdated = createPayment(env, env.accountId, {
      dealId: deal.id,
      paymentDate: '2026-12-05',
      amountCents: 600_000,
      method: 'cash',
    });
    const backdatedDetail = getDealDetail(env, env.accountId, deal.id);
    expect(backdatedDetail.ledger.payments.map((item) => item.paymentId)).toEqual([
      backdated.id,
      paymentA.id,
      paymentB.id,
    ]);
    expect(backdatedDetail.ledger.plans.map((item) => [item.allocatedCents, item.status])).toEqual([
      [1_000_000, 'settled'],
      [1_000_000, 'settled'],
      [200_000, 'partial'],
    ]);
    expect(backdatedDetail.ledger).toMatchObject({
      totalPaidCents: 2_200_000,
      outstandingCents: 800_000,
      overdueCents: 0,
      status: 'partial',
    });
    expect(backdatedDetail.ledger.payments[0]?.allocations).toEqual([
      { planId: backdatedDetail.ledger.plans[0]?.planId, planIndex: 1, amountCents: 600_000 },
    ]);
    expect(backdatedDetail.ledger.payments[1]?.allocations).toEqual([
      { planId: backdatedDetail.ledger.plans[0]?.planId, planIndex: 1, amountCents: 400_000 },
      { planId: backdatedDetail.ledger.plans[1]?.planId, planIndex: 2, amountCents: 1_000_000 },
      { planId: backdatedDetail.ledger.plans[2]?.planId, planIndex: 3, amountCents: 100_000 },
    ]);
    expect(backdatedDetail.ledger.payments[2]?.allocations).toEqual([
      { planId: backdatedDetail.ledger.plans[2]?.planId, planIndex: 3, amountCents: 100_000 },
    ]);

    const customer2 = createCustomer(env, env.accountId, { name: '己公司' });
    const overdueDeal = createDeal(env, env.accountId, {
      customerId: customer2.id,
      name: '逾期边界',
      dealDate: '2026-12-10',
      amountCents: 20000,
      plans: [
        { amountCents: 10000, dueDate: '2026-12-18' },
        { amountCents: 10000, dueDate: '2026-12-17' },
      ],
    });
    const beforePay = getDealDetail(env, env.accountId, overdueDeal.id);
    expect(
      beforePay.ledger.plans.map((item) => [item.dueDate, item.status, item.overdueDays]),
    ).toEqual([
      ['2026-12-17', 'overdue', 1],
      ['2026-12-18', 'unpaid', 0],
    ]);
    expect(beforePay.ledger).toMatchObject({
      overdueCents: 10000,
      status: 'overdue',
    });

    createPayment(env, env.accountId, {
      dealId: overdueDeal.id,
      paymentDate: '2026-12-18',
      amountCents: 10000,
      method: 'alipay',
    });
    const afterPay = getDealDetail(env, env.accountId, overdueDeal.id);
    expect(
      afterPay.ledger.plans.map((item) => [item.dueDate, item.status, item.outstandingCents]),
    ).toEqual([
      ['2026-12-17', 'settled', 0],
      ['2026-12-18', 'unpaid', 10000],
    ]);
    expect(afterPay.ledger).toMatchObject({
      totalPaidCents: 10000,
      outstandingCents: 10000,
      overdueCents: 0,
      status: 'partial',
    });
  });

  it('PAY-R4：编辑已生效回款按“当前未收总额 + 本笔原金额”校验并重算', () => {
    const customer = createCustomer(env, env.accountId, { name: '庚公司' });
    const deal = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '编辑测试',
      dealDate: '2026-12-01',
      amountCents: 100000,
      plans: [{ amountCents: 100000, dueDate: '2026-12-20' }],
    });
    const paymentA = createPayment(env, env.accountId, {
      dealId: deal.id,
      paymentDate: '2026-12-10',
      amountCents: 60000,
      method: 'bank_transfer',
    });
    const paymentB = createPayment(env, env.accountId, {
      dealId: deal.id,
      paymentDate: '2026-12-11',
      amountCents: 30000,
      method: 'cash',
    });

    const overEditA = expectError(
      () => updatePayment(env, env.accountId, paymentA.id, { amountCents: 70001 }),
      'VALIDATION_ERROR',
    );
    expect(overEditA.message).toBe('当前最多可登记回款 700.00 元');
    expect(overEditA.details).toEqual({ field: 'amountCents', maxAmountCents: 70000 });

    const editedA = updatePayment(env, env.accountId, paymentA.id, {
      amountCents: 70000,
      remark: '调整金额',
    });
    expect(editedA.amountCents).toBe(70000);
    expect(editedA.remark).toBe('调整金额');
    const fullDetail = getDealDetail(env, env.accountId, deal.id);
    expect(fullDetail.ledger).toMatchObject({
      totalPaidCents: 100000,
      outstandingCents: 0,
      status: 'settled',
    });

    const overEditB = expectError(
      () => updatePayment(env, env.accountId, paymentB.id, { amountCents: 30001 }),
      'VALIDATION_ERROR',
    );
    expect(overEditB.message).toBe('当前最多可登记回款 300.00 元');
    expect(overEditB.details).toEqual({ field: 'amountCents', maxAmountCents: 30000 });

    const editedB = updatePayment(env, env.accountId, paymentB.id, {
      amountCents: 10000,
      paymentDate: '2026-12-05',
    });
    expect(editedB.amountCents).toBe(10000);
    expect(editedB.paymentDate).toBe('2026-12-05');
    const rebalanced = getDealDetail(env, env.accountId, deal.id);
    expect(rebalanced.ledger).toMatchObject({
      totalPaidCents: 80000,
      outstandingCents: 20000,
      status: 'partial',
    });
    expect(rebalanced.ledger.payments.map((item) => item.paymentId)).toEqual([
      paymentB.id,
      paymentA.id,
    ]);
  });

  it('PAY-R5：作废回款后重算，恢复时重新校验上限；已作废记录不可编辑', () => {
    const customer = createCustomer(env, env.accountId, { name: '辛公司' });
    const deal = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '作废恢复测试',
      dealDate: '2026-12-01',
      amountCents: 100000,
      plans: [{ amountCents: 100000, dueDate: '2026-12-10' }],
    });
    const paymentA = createPayment(env, env.accountId, {
      dealId: deal.id,
      paymentDate: '2026-12-10',
      amountCents: 60000,
      method: 'bank_transfer',
    });
    const paymentB = createPayment(env, env.accountId, {
      dealId: deal.id,
      paymentDate: '2026-12-11',
      amountCents: 40000,
      method: 'cash',
    });
    expect(getDealDetail(env, env.accountId, deal.id).ledger.status).toBe('settled');

    const voidedB = voidPayment(env, env.accountId, paymentB.id);
    expect(voidedB.status).toBe('voided');
    expect(voidedB.voidedAt).not.toBeNull();
    const afterVoid = getDealDetail(env, env.accountId, deal.id);
    expect(afterVoid.ledger).toMatchObject({
      totalPaidCents: 60000,
      outstandingCents: 40000,
      overdueCents: 40000,
      status: 'overdue',
    });
    expect(afterVoid.ledger.payments.map((item) => item.paymentId)).toEqual([paymentA.id]);

    expectError(() => voidPayment(env, env.accountId, paymentB.id), 'PAYMENT_NOT_ACTIVE');
    expectError(
      () => updatePayment(env, env.accountId, paymentB.id, { amountCents: 10000 }),
      'PAYMENT_VOIDED',
    );

    const paymentC = createPayment(env, env.accountId, {
      dealId: deal.id,
      paymentDate: '2026-12-12',
      amountCents: 30000,
      method: 'wechat',
    });
    const restoreTooLarge = expectError(
      () => restorePayment(env, env.accountId, paymentB.id),
      'VALIDATION_ERROR',
    );
    expect(restoreTooLarge.message).toBe('当前最多可登记回款 100.00 元');
    expect(restoreTooLarge.details).toEqual({ field: 'amountCents', maxAmountCents: 10000 });
    expect(getPayment(env, env.accountId, paymentB.id).status).toBe('voided');

    voidPayment(env, env.accountId, paymentC.id);
    const restoredB = restorePayment(env, env.accountId, paymentB.id);
    expect(restoredB.status).toBe('active');
    expect(restoredB.voidedAt).toBeNull();
    const finalDetail = getDealDetail(env, env.accountId, deal.id);
    expect(finalDetail.ledger).toMatchObject({
      totalPaidCents: 100000,
      outstandingCents: 0,
      overdueCents: 0,
      status: 'settled',
    });
    expect(finalDetail.ledger.plans[0]).toMatchObject({
      allocatedCents: 100000,
      outstandingCents: 0,
      status: 'settled',
    });
    expect(finalDetail.ledger.payments.map((item) => item.paymentId)).toEqual([
      paymentA.id,
      paymentB.id,
    ]);
    const allPayments = listPaymentsByDeal(env, env.accountId, deal.id);
    expect(allPayments.map((item) => item.status)).toEqual(['voided', 'active', 'active']);

    expectError(() => restorePayment(env, env.accountId, paymentA.id), 'PAYMENT_NOT_VOIDED');
  });

  it('数据隔离：其他账号无法读取或修改不属于自己的成交单与回款', () => {
    const otherAccountId = env.createAccount('other');
    const customer = createCustomer(env, env.accountId, { name: '隔离客户' });
    const deal = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '隔离成交',
      dealDate: '2026-12-10',
      amountCents: 10000,
      plans: [{ amountCents: 10000, dueDate: '2026-12-20' }],
    });
    const payment = createPayment(env, env.accountId, {
      dealId: deal.id,
      paymentDate: '2026-12-12',
      amountCents: 1000,
      method: 'cash',
    });

    expectError(() => getDealById(env, otherAccountId, deal.id), 'NOT_FOUND');
    expectError(() => getDealDetail(env, otherAccountId, deal.id), 'NOT_FOUND');
    expectError(() => updateDeal(env, otherAccountId, deal.id, { name: 'x' }), 'NOT_FOUND');
    expectError(() => voidDeal(env, otherAccountId, deal.id), 'NOT_FOUND');
    expectError(
      () =>
        createPayment(env, otherAccountId, {
          dealId: deal.id,
          paymentDate: '2026-12-12',
          amountCents: 1,
          method: 'cash',
        }),
      'NOT_FOUND',
    );
    expectError(() => getPayment(env, otherAccountId, payment.id), 'NOT_FOUND');
    expectError(() => updatePayment(env, otherAccountId, payment.id, { remark: 'x' }), 'NOT_FOUND');
    expectError(() => voidPayment(env, otherAccountId, payment.id), 'NOT_FOUND');
    expectError(() => restorePayment(env, otherAccountId, payment.id), 'NOT_FOUND');
  });
});
