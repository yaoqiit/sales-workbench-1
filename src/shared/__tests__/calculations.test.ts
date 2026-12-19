import { describe, expect, it } from 'vitest';
import {
  allocatePayments,
  buildDealLedger,
  computeCustomerPaymentStatus,
  computeDealPaymentStatus,
  computeNetContributionCents,
  computePlanStatus,
  getMaxEditablePaymentCents,
  getMaxRegisterablePaymentCents,
  getPlanDisplayName,
  isDateOnlyInMonth,
  isTimestampInMonth,
  isoToShanghaiDate,
  type AllocationPaymentInput,
  type AllocationPlanInput,
} from '../calculations';
import { parseYuanToCents } from '../money';

const CREATED_AT = '2026-01-01T00:00:00.000Z';

function plan(
  id: number,
  amountCents: number,
  dueDate: string,
  createdAt: string = CREATED_AT,
  name = '',
): AllocationPlanInput {
  return { id, name, amountCents, dueDate, createdAt };
}

function payment(
  id: number,
  amountCents: number,
  paymentDate: string,
  createdAt: string = CREATED_AT,
): AllocationPaymentInput {
  return { id, amountCents, paymentDate, createdAt };
}

describe('回款自动冲抵与计划状态计算', () => {
  it('空数据：无计划、无回款时保持零值与未回款状态', () => {
    expect(allocatePayments([], [])).toEqual({
      plans: [],
      payments: [],
      totalAllocatedCents: 0,
      totalUnallocatedCents: 0,
    });
    const ledger = buildDealLedger({
      dealId: 1,
      dealAmountCents: 10000,
      plans: [],
      activePayments: [],
      today: '2026-12-18',
    });
    expect(ledger).toMatchObject({
      dealId: 1,
      dealAmountCents: 10000,
      totalPaidCents: 0,
      outstandingCents: 10000,
      overdueCents: 0,
      status: 'unpaid',
      plans: [],
      payments: [],
    });
  });

  it('无回款与逾期边界日期：到期日早于今天才算逾期，当天不算', () => {
    const plans = [
      plan(1, 100, '2026-12-17'),
      plan(2, 200, '2026-12-18'),
      plan(3, 300, '2026-12-19'),
    ];
    const ledger = buildDealLedger({
      dealId: 7,
      dealAmountCents: 600,
      plans,
      activePayments: [],
      today: '2026-12-18',
    });
    expect(
      ledger.plans.map((item) => [item.index, item.dueDate, item.status, item.overdueDays]),
    ).toEqual([
      [1, '2026-12-17', 'overdue', 1],
      [2, '2026-12-18', 'unpaid', 0],
      [3, '2026-12-19', 'unpaid', 0],
    ]);
    expect(ledger.plans.map((item) => item.displayName)).toEqual(['第 1 期', '第 2 期', '第 3 期']);
    expect(ledger.status).toBe('overdue');
    expect(ledger.overdueCents).toBe(100);
    expect(ledger.outstandingCents).toBe(600);

    // 到期日等于“今天”不是逾期；到次日才逾期
    expect(computePlanStatus(200, 0, '2026-12-18', '2026-12-18')).toBe('unpaid');
    expect(computePlanStatus(200, 0, '2026-12-18', '2026-12-19')).toBe('overdue');
    // 已结清优先级高于逾期
    expect(computePlanStatus(200, 200, '2026-12-01', '2026-12-18')).toBe('settled');
    // 部分回款且未到期
    expect(computePlanStatus(200, 50, '2026-12-20', '2026-12-18')).toBe('partial');
    // 部分回款且已到期未结清 → 已逾期
    expect(computePlanStatus(200, 50, '2026-12-10', '2026-12-18')).toBe('overdue');
  });

  it('跨期冲抵：单笔回款按到期日顺序覆盖多期', () => {
    const plans = [
      plan(1, 1_000_000, '2027-01-10', '2026-12-01T00:00:00.000Z'),
      plan(2, 1_000_000, '2027-02-10', '2026-12-01T00:00:00.000Z'),
      plan(3, 1_000_000, '2027-03-10', '2026-12-01T00:00:00.000Z'),
    ];
    const payments = [payment(11, 1_500_000, '2027-01-15', '2027-01-15T00:00:00.000Z')];
    const ledger = buildDealLedger({
      dealId: 1,
      dealAmountCents: 3_000_000,
      plans,
      activePayments: payments,
      today: '2027-01-20',
    });
    expect(
      ledger.plans.map((item) => [
        item.planId,
        item.allocatedCents,
        item.outstandingCents,
        item.status,
      ]),
    ).toEqual([
      [1, 1_000_000, 0, 'settled'],
      [2, 500_000, 500_000, 'partial'],
      [3, 0, 1_000_000, 'unpaid'],
    ]);
    expect(ledger.totalPaidCents).toBe(1_500_000);
    expect(ledger.outstandingCents).toBe(1_500_000);
    expect(ledger.overdueCents).toBe(0);
    expect(ledger.status).toBe('partial');
    expect(ledger.payments[0]?.allocations).toEqual([
      { planId: 1, planIndex: 1, amountCents: 1_000_000 },
      { planId: 2, planIndex: 2, amountCents: 500_000 },
    ]);
    expect(ledger.payments[0]?.unallocatedCents).toBe(0);
  });

  it('按到期日排序分配并自动编号，不受录入顺序影响', () => {
    const plans = [
      plan(10, 100, '2027-03-01', CREATED_AT, '尾款'),
      plan(11, 100, '2027-01-01', CREATED_AT),
      plan(12, 100, '2027-02-01', CREATED_AT),
    ];
    const result = allocatePayments(plans, [payment(1, 250, '2027-01-05')]);
    expect(
      result.plans.map((item) => [item.planId, item.index, item.name, item.allocatedCents]),
    ).toEqual([
      [11, 1, '', 100],
      [12, 2, '', 100],
      [10, 3, '尾款', 50],
    ]);
    expect(result.payments[0]?.allocations).toEqual([
      { planId: 11, planIndex: 1, amountCents: 100 },
      { planId: 12, planIndex: 2, amountCents: 100 },
      { planId: 10, planIndex: 3, amountCents: 50 },
    ]);
    expect(getPlanDisplayName('', 4)).toBe('第 4 期');
    expect(getPlanDisplayName(' 首付款 ', 1)).toBe('首付款');
  });

  it('同日多笔回款按创建时间升序冲抵；到期日相同按计划创建时间升序', () => {
    const plans = [plan(1, 100, '2027-01-10', CREATED_AT), plan(2, 100, '2027-02-10', CREATED_AT)];
    const payments = [
      payment(1, 80, '2027-01-05', '2027-01-05T10:00:00.000Z'),
      payment(2, 70, '2027-01-05', '2027-01-05T09:00:00.000Z'),
    ];
    const result = allocatePayments(plans, payments);
    expect(result.payments.map((item) => item.paymentId)).toEqual([2, 1]);
    expect(result.payments[0]?.allocations).toEqual([{ planId: 1, planIndex: 1, amountCents: 70 }]);
    expect(result.payments[1]?.allocations).toEqual([
      { planId: 1, planIndex: 1, amountCents: 30 },
      { planId: 2, planIndex: 2, amountCents: 50 },
    ]);

    const sameDuePlans = [
      plan(20, 100, '2027-01-10', '2026-01-02T00:00:00.000Z'),
      plan(21, 100, '2027-01-10', '2026-01-01T00:00:00.000Z'),
    ];
    const sameDueResult = allocatePayments(sameDuePlans, [payment(1, 50, '2027-01-01')]);
    expect(sameDueResult.plans.map((item) => item.planId)).toEqual([21, 20]);
  });

  it('补录历史回款后按回款日期重新排序并重算各期', () => {
    const plans = [
      plan(1, 100, '2027-03-10'),
      plan(2, 100, '2027-04-10'),
      plan(3, 100, '2027-05-10'),
    ];
    // 2 月 15 日回款先登记，2 月 1 日回款后补录（创建时间更晚）
    const payments = [
      payment(1, 150, '2027-02-15', '2027-02-01T00:00:00.000Z'),
      payment(2, 80, '2027-02-01', '2027-02-10T00:00:00.000Z'),
    ];
    const ledger = buildDealLedger({
      dealId: 1,
      dealAmountCents: 300,
      plans,
      activePayments: payments,
      today: '2027-02-20',
    });
    expect(ledger.payments.map((item) => item.paymentId)).toEqual([2, 1]);
    expect(ledger.payments[0]?.allocations).toEqual([{ planId: 1, planIndex: 1, amountCents: 80 }]);
    expect(ledger.payments[1]?.allocations).toEqual([
      { planId: 1, planIndex: 1, amountCents: 20 },
      { planId: 2, planIndex: 2, amountCents: 100 },
      { planId: 3, planIndex: 3, amountCents: 30 },
    ]);
    expect(
      ledger.plans.map((item) => [item.allocatedCents, item.outstandingCents, item.status]),
    ).toEqual([
      [100, 0, 'settled'],
      [100, 0, 'settled'],
      [30, 70, 'partial'],
    ]);
  });

  it('两位小数精度：按分计算分摊无浮点误差，支持最大金额边界', () => {
    const plans = [plan(1, 10, '2027-01-01'), plan(2, 20, '2027-02-01'), plan(3, 30, '2027-03-01')];
    const payments = [
      payment(1, 1, '2027-01-01'),
      payment(2, 9, '2027-01-02'),
      payment(3, 20, '2027-01-03'),
      payment(4, 30, '2027-01-04'),
    ];
    const ledger = buildDealLedger({
      dealId: 1,
      dealAmountCents: 60,
      plans,
      activePayments: payments,
      today: '2027-01-10',
    });
    expect(ledger.plans.map((item) => item.allocatedCents)).toEqual([10, 20, 30]);
    expect(ledger.totalPaidCents).toBe(60);
    expect(ledger.outstandingCents).toBe(0);
    expect(ledger.status).toBe('settled');
    expect(parseYuanToCents('0.10') + parseYuanToCents('0.20')).toBe(parseYuanToCents('0.30'));

    const maxAmount = 9_999_999_999;
    const maxLedger = buildDealLedger({
      dealId: 2,
      dealAmountCents: maxAmount,
      plans: [plan(1, 5_000_000_000, '2027-01-01'), plan(2, 4_999_999_999, '2027-02-01')],
      activePayments: [payment(1, maxAmount, '2027-01-05')],
      today: '2027-01-10',
    });
    expect(maxLedger.status).toBe('settled');
    expect(maxLedger.plans.map((item) => item.allocatedCents)).toEqual([
      5_000_000_000, 4_999_999_999,
    ]);
    expect(maxLedger.totalAllocatedCents).toBe(maxAmount);
  });

  it('回款超过计划总额时未分配金额单独记录，不突破计划金额', () => {
    const ledger = buildDealLedger({
      dealId: 1,
      dealAmountCents: 100,
      plans: [plan(1, 50, '2027-01-01'), plan(2, 50, '2027-02-01')],
      activePayments: [payment(1, 120, '2027-01-02')],
      today: '2027-01-10',
    });
    expect(ledger.totalPaidCents).toBe(120);
    expect(ledger.totalAllocatedCents).toBe(100);
    expect(ledger.payments[0]?.unallocatedCents).toBe(20);
    expect(ledger.outstandingCents).toBe(0);
    expect(ledger.status).toBe('settled');
  });

  it('可登记回款上限与编辑上限', () => {
    expect(getMaxRegisterablePaymentCents(1000, [])).toBe(1000);
    expect(getMaxRegisterablePaymentCents(1000, [{ amountCents: 300 }, { amountCents: 200 }])).toBe(
      500,
    );
    expect(getMaxRegisterablePaymentCents(1000, [{ amountCents: 1000 }])).toBe(0);
    expect(getMaxRegisterablePaymentCents(1000, [{ amountCents: 1200 }])).toBe(0);
    expect(
      getMaxEditablePaymentCents(
        1000,
        [
          { id: 1, amountCents: 300 },
          { id: 2, amountCents: 200 },
        ],
        1,
      ),
    ).toBe(800);
    expect(
      getMaxEditablePaymentCents(
        1000,
        [
          { id: 1, amountCents: 300 },
          { id: 2, amountCents: 200 },
        ],
        2,
      ),
    ).toBe(700);
    expect(getMaxEditablePaymentCents(1000, [], 9)).toBe(1000);
  });

  it('成交单回款状态与已成交客户回款状态聚合', () => {
    expect(computeDealPaymentStatus(100, 0, 0)).toBe('unpaid');
    expect(computeDealPaymentStatus(100, 40, 0)).toBe('partial');
    expect(computeDealPaymentStatus(100, 100, 0)).toBe('settled');
    expect(computeDealPaymentStatus(100, 40, 10)).toBe('overdue');
    expect(computeDealPaymentStatus(100, 100, 0)).toBe('settled');

    expect(computeCustomerPaymentStatus([])).toBeNull();
    expect(
      computeCustomerPaymentStatus([
        { status: 'overdue', totalPaidCents: 50, overdueCents: 10 },
        { status: 'settled', totalPaidCents: 100, overdueCents: 0 },
      ]),
    ).toBe('overdue');
    expect(
      computeCustomerPaymentStatus([
        { status: 'settled', totalPaidCents: 100, overdueCents: 0 },
        { status: 'settled', totalPaidCents: 50, overdueCents: 0 },
      ]),
    ).toBe('settled');
    expect(
      computeCustomerPaymentStatus([
        { status: 'unpaid', totalPaidCents: 0, overdueCents: 0 },
        { status: 'unpaid', totalPaidCents: 0, overdueCents: 0 },
      ]),
    ).toBe('unpaid');
    expect(
      computeCustomerPaymentStatus([
        { status: 'settled', totalPaidCents: 100, overdueCents: 0 },
        { status: 'unpaid', totalPaidCents: 0, overdueCents: 0 },
      ]),
    ).toBe('partial');
    expect(
      computeCustomerPaymentStatus([{ status: 'partial', totalPaidCents: 30, overdueCents: 0 }]),
    ).toBe('partial');
  });

  it('净贡献与按 Asia/Shanghai 归属月份', () => {
    expect(computeNetContributionCents(100, 30)).toBe(70);
    expect(computeNetContributionCents(30, 100)).toBe(-70);
    expect(isoToShanghaiDate('2026-11-30T15:59:59.000Z')).toBe('2026-11-30');
    expect(isoToShanghaiDate('2026-11-30T16:00:00.000Z')).toBe('2026-12-01');
    expect(isTimestampInMonth('2026-11-30T16:30:00.000Z', '2026-12')).toBe(true);
    expect(isTimestampInMonth('2026-11-30T15:59:59.000Z', '2026-12')).toBe(false);
    expect(isTimestampInMonth('2026-12-31T15:59:59.000Z', '2026-12')).toBe(true);
    expect(isTimestampInMonth('2026-12-31T16:00:00.000Z', '2026-12')).toBe(false);
    expect(isDateOnlyInMonth('2026-12-01', '2026-12')).toBe(true);
    expect(isDateOnlyInMonth('2027-01-01', '2026-12')).toBe(false);
  });
});
