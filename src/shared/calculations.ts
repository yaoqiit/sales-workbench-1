import { diffDays, formatDateInTimeZone } from './date';
import type { PaymentStatus, PlanStatus } from './domain';
import { formatCents } from './money';

export interface AllocationPlanInput {
  id: number;
  name: string;
  amountCents: number;
  dueDate: string;
  createdAt: string;
}

export interface AllocationPaymentInput {
  id: number;
  amountCents: number;
  paymentDate: string;
  createdAt: string;
}

export interface PlanAllocation {
  planId: number;
  planIndex: number;
  amountCents: number;
}

export interface AllocatedPayment {
  paymentId: number;
  amountCents: number;
  paymentDate: string;
  createdAt: string;
  allocations: PlanAllocation[];
  unallocatedCents: number;
}

export interface AllocatedPlan {
  planId: number;
  index: number;
  name: string;
  amountCents: number;
  allocatedCents: number;
  outstandingCents: number;
  dueDate: string;
  createdAt: string;
}

export interface AllocationResult {
  plans: AllocatedPlan[];
  payments: AllocatedPayment[];
  totalAllocatedCents: number;
  totalUnallocatedCents: number;
}

export interface PlanState {
  planId: number;
  index: number;
  name: string;
  displayName: string;
  amountCents: number;
  allocatedCents: number;
  outstandingCents: number;
  dueDate: string;
  createdAt: string;
  status: PlanStatus;
  overdueDays: number;
}

export interface DealLedger {
  dealId: number;
  dealAmountCents: number;
  totalPaidCents: number;
  totalAllocatedCents: number;
  outstandingCents: number;
  overdueCents: number;
  status: PaymentStatus;
  plans: PlanState[];
  payments: AllocatedPayment[];
}

export interface DealLedgerInput {
  dealId: number;
  dealAmountCents: number;
  plans: readonly AllocationPlanInput[];
  /** 仅传入“生效”的回款记录 */
  activePayments: readonly AllocationPaymentInput[];
  today: string;
}

function compareText(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function comparePlans(a: AllocationPlanInput, b: AllocationPlanInput): number {
  return compareText(a.dueDate, b.dueDate) || compareText(a.createdAt, b.createdAt) || a.id - b.id;
}

function comparePayments(a: AllocationPaymentInput, b: AllocationPaymentInput): number {
  return (
    compareText(a.paymentDate, b.paymentDate) ||
    compareText(a.createdAt, b.createdAt) ||
    a.id - b.id
  );
}

function assertNonNegativeCents(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label}必须是非负安全整数（分）`);
  }
}

export function getPlanDisplayName(name: string, index: number): string {
  const trimmed = name.trim();
  return trimmed === '' ? `第 ${index} 期` : trimmed;
}

/** 冲抵摘要文案，如“第 1 期 10,000.00；第 2 期 5,000.00” */
export function formatAllocationSummary(
  allocations: readonly { planDisplayName: string; amountCents: number }[],
): string {
  return allocations
    .map((item) => `${item.planDisplayName} ${formatCents(item.amountCents)}`)
    .join('；');
}

/**
 * 按规则自动冲抵：
 * - 回款按回款日期、创建时间、ID 升序
 * - 计划按到期日、创建时间、ID 升序
 * - 每笔回款依次冲抵最早到期且未结清的计划
 */
export function allocatePayments(
  plansInput: readonly AllocationPlanInput[],
  paymentsInput: readonly AllocationPaymentInput[],
): AllocationResult {
  for (const plan of plansInput) {
    assertNonNegativeCents(plan.amountCents, '计划金额');
  }
  for (const payment of paymentsInput) {
    assertNonNegativeCents(payment.amountCents, '回款金额');
  }

  const plans = [...plansInput].sort(comparePlans);
  const payments = [...paymentsInput].sort(comparePayments);
  const remaining = plans.map((plan) => plan.amountCents);
  const allocated = plans.map(() => 0);
  const paymentResults: AllocatedPayment[] = [];
  let totalAllocatedCents = 0;
  let totalUnallocatedCents = 0;

  for (const payment of payments) {
    let left = payment.amountCents;
    const allocations: PlanAllocation[] = [];
    for (let i = 0; i < plans.length && left > 0; i += 1) {
      const plan = plans[i];
      const capacity = remaining[i];
      if (plan === undefined || capacity === undefined || capacity <= 0) {
        continue;
      }
      const take = Math.min(capacity, left);
      remaining[i] = capacity - take;
      allocated[i] = (allocated[i] ?? 0) + take;
      left -= take;
      totalAllocatedCents += take;
      allocations.push({ planId: plan.id, planIndex: i + 1, amountCents: take });
    }
    totalUnallocatedCents += left;
    paymentResults.push({
      paymentId: payment.id,
      amountCents: payment.amountCents,
      paymentDate: payment.paymentDate,
      createdAt: payment.createdAt,
      allocations,
      unallocatedCents: left,
    });
  }

  const planResults: AllocatedPlan[] = plans.map((plan, i) => {
    const allocatedCents = allocated[i] ?? 0;
    return {
      planId: plan.id,
      index: i + 1,
      name: plan.name,
      amountCents: plan.amountCents,
      allocatedCents,
      outstandingCents: Math.max(plan.amountCents - allocatedCents, 0),
      dueDate: plan.dueDate,
      createdAt: plan.createdAt,
    };
  });

  return {
    plans: planResults,
    payments: paymentResults,
    totalAllocatedCents,
    totalUnallocatedCents,
  };
}

export function computePlanStatus(
  amountCents: number,
  allocatedCents: number,
  dueDate: string,
  today: string,
): PlanStatus {
  const cappedAllocated = Math.min(Math.max(allocatedCents, 0), amountCents);
  const outstanding = Math.max(amountCents - cappedAllocated, 0);
  if (outstanding === 0) {
    return 'settled';
  }
  if (dueDate < today) {
    return 'overdue';
  }
  if (cappedAllocated > 0) {
    return 'partial';
  }
  return 'unpaid';
}

export function computeDealPaymentStatus(
  dealAmountCents: number,
  totalPaidCents: number,
  overdueCents: number,
): PaymentStatus {
  if (overdueCents > 0) {
    return 'overdue';
  }
  if (totalPaidCents >= dealAmountCents) {
    return 'settled';
  }
  if (totalPaidCents <= 0) {
    return 'unpaid';
  }
  return 'partial';
}

export function buildDealLedger(input: DealLedgerInput): DealLedger {
  assertNonNegativeCents(input.dealAmountCents, '成交金额');
  const allocation = allocatePayments(input.plans, input.activePayments);
  const plans: PlanState[] = allocation.plans.map((plan) => {
    const status = computePlanStatus(
      plan.amountCents,
      plan.allocatedCents,
      plan.dueDate,
      input.today,
    );
    return {
      ...plan,
      displayName: getPlanDisplayName(plan.name, plan.index),
      status,
      overdueDays: status === 'overdue' ? diffDays(plan.dueDate, input.today) : 0,
    };
  });

  const totalPaidCents = input.activePayments.reduce(
    (sum, payment) => sum + payment.amountCents,
    0,
  );
  const outstandingCents = Math.max(input.dealAmountCents - totalPaidCents, 0);
  const overdueCents = plans.reduce(
    (sum, plan) => (plan.status === 'overdue' ? sum + plan.outstandingCents : sum),
    0,
  );
  const status = computeDealPaymentStatus(input.dealAmountCents, totalPaidCents, overdueCents);

  return {
    dealId: input.dealId,
    dealAmountCents: input.dealAmountCents,
    totalPaidCents,
    totalAllocatedCents: allocation.totalAllocatedCents,
    outstandingCents,
    overdueCents,
    status,
    plans,
    payments: allocation.payments,
  };
}

/** 当前可登记回款上限 = 成交金额 − 已生效回款合计（最小为 0） */
export function getMaxRegisterablePaymentCents(
  dealAmountCents: number,
  activePayments: readonly { amountCents: number }[],
): number {
  const paid = activePayments.reduce((sum, payment) => sum + payment.amountCents, 0);
  return Math.max(dealAmountCents - paid, 0);
}

/** 编辑某笔生效回款时可填写的金额上限 = 成交金额 − 其余生效回款合计 */
export function getMaxEditablePaymentCents(
  dealAmountCents: number,
  activePayments: readonly { id: number; amountCents: number }[],
  editingPaymentId: number,
): number {
  const paidByOthers = activePayments.reduce(
    (sum, payment) => (payment.id === editingPaymentId ? sum : sum + payment.amountCents),
    0,
  );
  return Math.max(dealAmountCents - paidByOthers, 0);
}

/** 已成交客户回款状态（按客户名下全部生效成交单聚合）；无生效成交单返回 null */
export function computeCustomerPaymentStatus(
  dealSummaries: readonly { status: PaymentStatus; totalPaidCents: number; overdueCents: number }[],
): PaymentStatus | null {
  if (dealSummaries.length === 0) {
    return null;
  }
  if (dealSummaries.some((deal) => deal.overdueCents > 0)) {
    return 'overdue';
  }
  if (dealSummaries.every((deal) => deal.status === 'settled')) {
    return 'settled';
  }
  const totalPaidCents = dealSummaries.reduce((sum, deal) => sum + deal.totalPaidCents, 0);
  if (totalPaidCents === 0) {
    return 'unpaid';
  }
  return 'partial';
}

export function computeNetContributionCents(paymentCents: number, expenseCents: number): number {
  return paymentCents - expenseCents;
}

/** 将 ISO 时间戳按其自然时区日期归属月份（Asia/Shanghai 口径） */
export function isoToShanghaiDate(isoTimestamp: string): string {
  return formatDateInTimeZone(new Date(isoTimestamp));
}

export function isDateOnlyInMonth(dateOnly: string, month: string): boolean {
  return dateOnly.slice(0, 7) === month;
}

export function isTimestampInMonth(isoTimestamp: string, month: string): boolean {
  return isDateOnlyInMonth(isoToShanghaiDate(isoTimestamp), month);
}
