import { addDays, diffDays } from '../../shared/date';
import type { FollowUpReminderItem } from '../../shared/api';
import type { CustomerIntention, CustomerStage, Expense } from '../../shared/domain';
import { sumCents } from '../../shared/money';
import { validationError } from '../errors';
import type { ServiceContext } from './context';
import { loadActiveDealLedgerBundles } from './dealLedger';
import { listPendingReimbursements } from './expenses';
import { assertId } from './validation';

export type { FollowUpReminderItem };

export interface PaymentPlanReminderItem {
  planId: number;
  planIndex: number;
  planName: string;
  dealId: number;
  dealName: string;
  customerId: number;
  customerName: string;
  dueDate: string;
  outstandingCents: number;
  overdueDays: number;
  daysUntilDue: number;
}

export interface PendingReimbursements {
  totalCents: number;
  items: Expense[];
}

export interface DashboardReminders {
  todayFollowUps: FollowUpReminderItem[];
  overdueFollowUps: FollowUpReminderItem[];
  upcomingPayments: PaymentPlanReminderItem[];
  overduePayments: PaymentPlanReminderItem[];
  pendingReimbursements: PendingReimbursements;
}

const INTENTION_WEIGHT: Record<CustomerIntention, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

export function buildPaymentPlanReminders(
  ctx: ServiceContext,
  account: number,
  today: string,
  days: number,
): { upcomingPayments: PaymentPlanReminderItem[]; overduePayments: PaymentPlanReminderItem[] } {
  const bundles = loadActiveDealLedgerBundles(ctx, account);
  const customerNameRows = ctx.db
    .prepare('SELECT id, name FROM customers WHERE account_id = ?')
    .all(account) as unknown as Array<{ id: number; name: string }>;
  const customerNames = new Map<number, string>();
  for (const row of customerNameRows) {
    customerNames.set(Number(row.id), row.name);
  }
  const upcomingBoundary = addDays(today, days);
  const upcomingPayments: PaymentPlanReminderItem[] = [];
  const overduePayments: PaymentPlanReminderItem[] = [];

  for (const bundle of bundles) {
    const customerName = customerNames.get(bundle.customerId) ?? '';
    for (const plan of bundle.ledger.plans) {
      if (plan.outstandingCents <= 0) {
        continue;
      }
      const base: PaymentPlanReminderItem = {
        planId: plan.planId,
        planIndex: plan.index,
        planName: plan.displayName,
        dealId: bundle.dealId,
        dealName: bundle.dealName,
        customerId: bundle.customerId,
        customerName,
        dueDate: plan.dueDate,
        outstandingCents: plan.outstandingCents,
        overdueDays: 0,
        daysUntilDue: diffDays(today, plan.dueDate),
      };
      if (plan.dueDate < today) {
        overduePayments.push({ ...base, overdueDays: diffDays(plan.dueDate, today) });
      } else if (plan.dueDate <= upcomingBoundary) {
        upcomingPayments.push(base);
      }
    }
  }
  upcomingPayments.sort(
    (a, b) =>
      (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0) ||
      a.customerId - b.customerId ||
      a.planIndex - b.planIndex,
  );
  overduePayments.sort(
    (a, b) =>
      b.overdueDays - a.overdueDays ||
      (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0) ||
      a.customerId - b.customerId ||
      a.planIndex - b.planIndex,
  );
  return { upcomingPayments, overduePayments };
}

function validateReminderDays(days: number): number {
  if (!Number.isSafeInteger(days) || days < 0 || days > 366) {
    throw validationError('days', '查询天数不合法');
  }
  return days;
}

/** 近 N 天（默认 7 天，含今天）待回款计划：到期日在今天至未来 N 天内且尚未结清 */
export function getUpcomingPaymentReminders(
  ctx: ServiceContext,
  accountId: number,
  days = 7,
): PaymentPlanReminderItem[] {
  const account = assertId('accountId', accountId, '账号 ID');
  const rangeDays = validateReminderDays(days);
  return buildPaymentPlanReminders(ctx, account, ctx.clock.today(), rangeDays).upcomingPayments;
}

/** 已逾期回款计划：到期日早于今天且仍有未收金额 */
export function getOverduePaymentReminders(
  ctx: ServiceContext,
  accountId: number,
): PaymentPlanReminderItem[] {
  const account = assertId('accountId', accountId, '账号 ID');
  return buildPaymentPlanReminders(ctx, account, ctx.clock.today(), 7).overduePayments;
}

export function getPaymentPlanReminders(
  ctx: ServiceContext,
  accountId: number,
  days = 7,
): { upcomingPayments: PaymentPlanReminderItem[]; overduePayments: PaymentPlanReminderItem[] } {
  const account = assertId('accountId', accountId, '账号 ID');
  const rangeDays = validateReminderDays(days);
  return buildPaymentPlanReminders(ctx, account, ctx.clock.today(), rangeDays);
}

export function getDashboardReminders(ctx: ServiceContext, accountId: number): DashboardReminders {
  const account = assertId('accountId', accountId, '账号 ID');
  const today = ctx.clock.today();

  const customerRows = ctx.db
    .prepare(
      `SELECT id, name, stage, intention, last_follow_up_at, next_follow_up_date
       FROM customers
       WHERE account_id = ? AND archived_at IS NULL AND stage <> 'lost' AND next_follow_up_date IS NOT NULL`,
    )
    .all(account) as unknown as Array<{
    id: number;
    name: string;
    stage: CustomerStage;
    intention: CustomerIntention;
    last_follow_up_at: string | null;
    next_follow_up_date: string;
  }>;

  const todayFollowUps: FollowUpReminderItem[] = [];
  const overdueFollowUps: FollowUpReminderItem[] = [];
  for (const row of customerRows) {
    const item: FollowUpReminderItem = {
      customerId: Number(row.id),
      customerName: row.name,
      stage: row.stage,
      intention: row.intention,
      lastFollowUpAt: row.last_follow_up_at,
      nextFollowUpDate: row.next_follow_up_date,
      overdueDays: 0,
    };
    if (row.next_follow_up_date === today) {
      todayFollowUps.push(item);
    } else if (row.next_follow_up_date < today) {
      overdueFollowUps.push({
        ...item,
        overdueDays: diffDays(row.next_follow_up_date, today),
      });
    }
  }
  todayFollowUps.sort(
    (a, b) =>
      INTENTION_WEIGHT[b.intention] - INTENTION_WEIGHT[a.intention] || a.customerId - b.customerId,
  );
  overdueFollowUps.sort((a, b) => b.overdueDays - a.overdueDays || a.customerId - b.customerId);

  const { upcomingPayments, overduePayments } = buildPaymentPlanReminders(ctx, account, today, 7);

  const items = listPendingReimbursements(ctx, account);
  return {
    todayFollowUps,
    overdueFollowUps,
    upcomingPayments,
    overduePayments,
    pendingReimbursements: {
      totalCents: sumCents(items.map((item) => item.amountCents)),
      items,
    },
  };
}
