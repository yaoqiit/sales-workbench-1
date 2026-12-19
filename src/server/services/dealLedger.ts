import { buildDealLedger, type DealLedger } from '../../shared/calculations';
import type { ServiceContext } from './context';
import { assertId } from './validation';

export interface ActiveDealLedgerBundle {
  dealId: number;
  customerId: number;
  dealName: string;
  dealDate: string;
  dealAmountCents: number;
  ledger: DealLedger;
}

interface ActiveDealRow {
  id: number;
  customer_id: number;
  name: string;
  deal_date: string;
  amount_cents: number;
}

interface PlanRow {
  id: number;
  deal_id: number;
  name: string;
  amount_cents: number;
  due_date: string;
  created_at: string;
}

interface PaymentRow {
  id: number;
  deal_id: number;
  amount_cents: number;
  payment_date: string;
  created_at: string;
}

/** 汇总指定账号（可限定客户）下全部生效成交单的实时台账 */
export function loadActiveDealLedgerBundles(
  ctx: ServiceContext,
  accountId: number,
  options: { customerId?: number } = {},
): ActiveDealLedgerBundle[] {
  const account = assertId('accountId', accountId, '账号 ID');
  const customerFilter =
    options.customerId === undefined ? null : assertId('customerId', options.customerId, '客户 ID');

  const dealRows = (customerFilter === null
    ? ctx.db
        .prepare(
          `SELECT id, customer_id, name, deal_date, amount_cents FROM deals
             WHERE account_id = ? AND status = 'active' ORDER BY id ASC`,
        )
        .all(account)
    : ctx.db
        .prepare(
          `SELECT id, customer_id, name, deal_date, amount_cents FROM deals
             WHERE account_id = ? AND status = 'active' AND customer_id = ? ORDER BY id ASC`,
        )
        .all(account, customerFilter)) as unknown as ActiveDealRow[];

  if (dealRows.length === 0) {
    return [];
  }
  const dealIds = new Set(dealRows.map((row) => Number(row.id)));

  const planRows = ctx.db
    .prepare(
      `SELECT id, deal_id, name, amount_cents, due_date, created_at FROM payment_plans
       WHERE account_id = ? ORDER BY due_date ASC, created_at ASC, id ASC`,
    )
    .all(account) as unknown as PlanRow[];
  const paymentRows = ctx.db
    .prepare(
      `SELECT id, deal_id, amount_cents, payment_date, created_at FROM payment_records
       WHERE account_id = ? AND status = 'active' ORDER BY payment_date ASC, created_at ASC, id ASC`,
    )
    .all(account) as unknown as PaymentRow[];

  const plansByDeal = new Map<number, PlanRow[]>();
  for (const row of planRows) {
    const dealId = Number(row.deal_id);
    if (!dealIds.has(dealId)) continue;
    const list = plansByDeal.get(dealId);
    if (list === undefined) {
      plansByDeal.set(dealId, [row]);
    } else {
      list.push(row);
    }
  }
  const paymentsByDeal = new Map<number, PaymentRow[]>();
  for (const row of paymentRows) {
    const dealId = Number(row.deal_id);
    if (!dealIds.has(dealId)) continue;
    const list = paymentsByDeal.get(dealId);
    if (list === undefined) {
      paymentsByDeal.set(dealId, [row]);
    } else {
      list.push(row);
    }
  }

  const today = ctx.clock.today();
  return dealRows.map((deal) => {
    const dealId = Number(deal.id);
    const plans = (plansByDeal.get(dealId) ?? []).map((row) => ({
      id: Number(row.id),
      name: row.name,
      amountCents: Number(row.amount_cents),
      dueDate: row.due_date,
      createdAt: row.created_at,
    }));
    const activePayments = (paymentsByDeal.get(dealId) ?? []).map((row) => ({
      id: Number(row.id),
      amountCents: Number(row.amount_cents),
      paymentDate: row.payment_date,
      createdAt: row.created_at,
    }));
    return {
      dealId,
      customerId: Number(deal.customer_id),
      dealName: deal.name,
      dealDate: deal.deal_date,
      dealAmountCents: Number(deal.amount_cents),
      ledger: buildDealLedger({
        dealId,
        dealAmountCents: Number(deal.amount_cents),
        plans,
        activePayments,
        today,
      }),
    };
  });
}
