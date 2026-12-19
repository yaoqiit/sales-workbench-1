import {
  buildDealLedger,
  type AllocationPaymentInput,
  type DealLedger,
} from '../../shared/calculations';
import type { Customer, CustomerStage, Deal, DealStatus } from '../../shared/domain';
import { formatCents, sumCents } from '../../shared/money';
import { withTransaction } from '../db/transaction';
import { businessRuleError, notFoundError, validationError } from '../errors';
import type { ServiceContext } from './context';
import { getCustomer } from './customers';
import {
  assertId,
  validateCents,
  validateDateOnly,
  validateEnum,
  validateFreeText,
  validateNotAfterToday,
  validateOptionalText,
  validateRequiredText,
} from './validation';

interface DealRow {
  id: number;
  account_id: number;
  customer_id: number;
  name: string;
  deal_date: string;
  amount_cents: number;
  remark: string;
  status: DealStatus;
  voided_at: string | null;
  created_at: string;
  updated_at: string;
}

interface PaymentPlanRow {
  id: number;
  account_id: number;
  deal_id: number;
  name: string;
  amount_cents: number;
  due_date: string;
  created_at: string;
  updated_at: string;
}

export interface PaymentPlanInput {
  name?: string;
  amountCents: number;
  dueDate: string;
}

export interface DealCreateInput {
  customerId: number;
  name: string;
  dealDate: string;
  amountCents: number;
  remark?: string;
  plans?: readonly PaymentPlanInput[];
}

export interface DealUpdateInput {
  name?: string;
  dealDate?: string;
  amountCents?: number;
  remark?: string;
  plans?: readonly PaymentPlanInput[];
}

export interface VoidDealOptions {
  fallbackStage?: Exclude<CustomerStage, 'won' | 'potential'>;
  fallbackLostReason?: string;
}

export interface VoidDealResult {
  deal: Deal;
  customer: Customer;
  unlinkedExpenseCount: number;
}

export interface DealDetail {
  deal: Deal;
  expectedSettleDate: string | null;
  ledger: DealLedger;
  associatedExpenseCents: number;
  netContributionCents: number;
}

interface NormalizedPlan {
  name: string;
  amountCents: number;
  dueDate: string;
}

const FALLBACK_STAGES = ['following', 'paused', 'lost'] as const;

function mapDeal(row: DealRow): Deal {
  return {
    id: Number(row.id),
    accountId: Number(row.account_id),
    customerId: Number(row.customer_id),
    name: row.name,
    dealDate: row.deal_date,
    amountCents: Number(row.amount_cents),
    remark: row.remark,
    status: row.status,
    voidedAt: row.voided_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getDealRow(ctx: ServiceContext, accountId: number, dealId: number): DealRow | undefined {
  return ctx.db
    .prepare('SELECT * FROM deals WHERE id = ? AND account_id = ?')
    .get(dealId, accountId) as unknown as DealRow | undefined;
}

function requireDealRow(ctx: ServiceContext, accountId: number, dealId: number): DealRow {
  const row = getDealRow(ctx, accountId, dealId);
  if (row === undefined) {
    throw notFoundError('成交单不存在');
  }
  return row;
}

function getPlanRows(ctx: ServiceContext, accountId: number, dealId: number): PaymentPlanRow[] {
  return ctx.db
    .prepare(
      `SELECT * FROM payment_plans WHERE account_id = ? AND deal_id = ?
       ORDER BY due_date ASC, created_at ASC, id ASC`,
    )
    .all(accountId, dealId) as unknown as PaymentPlanRow[];
}

function getActivePaymentInputs(
  ctx: ServiceContext,
  accountId: number,
  dealId: number,
): AllocationPaymentInput[] {
  const rows = ctx.db
    .prepare(
      `SELECT id, amount_cents, payment_date, created_at FROM payment_records
       WHERE account_id = ? AND deal_id = ? AND status = 'active'`,
    )
    .all(accountId, dealId) as unknown as Array<{
    id: number;
    amount_cents: number;
    payment_date: string;
    created_at: string;
  }>;
  return rows.map((row) => ({
    id: Number(row.id),
    amountCents: Number(row.amount_cents),
    paymentDate: row.payment_date,
    createdAt: row.created_at,
  }));
}

function normalizePlans(
  plans: readonly PaymentPlanInput[],
  dealAmountCents: number,
): NormalizedPlan[] {
  if (!Array.isArray(plans) || plans.length === 0) {
    throw validationError('plans', '至少需要一条回款计划');
  }
  const normalized: NormalizedPlan[] = [];
  let total = 0;
  for (let i = 0; i < plans.length; i += 1) {
    const plan = plans[i];
    if (plan === undefined) {
      continue;
    }
    const indexLabel = `第 ${i + 1} 期`;
    const name =
      plan.name === undefined
        ? ''
        : validateOptionalText('plans', plan.name, 50, `${indexLabel}计划名称`);
    const amountCents = validateCents('plans', plan.amountCents, `${indexLabel}计划金额`);
    const dueDate = validateDateOnly('plans', plan.dueDate, `${indexLabel}到期日`);
    total += amountCents;
    if (!Number.isSafeInteger(total)) {
      throw validationError('plans', '回款计划金额合计超出可计算范围');
    }
    normalized.push({ name, amountCents, dueDate });
  }
  if (total !== dealAmountCents) {
    throw validationError(
      'plans',
      `回款计划金额合计 ${formatCents(total)} 元必须等于成交金额 ${formatCents(dealAmountCents)} 元`,
      { planTotalCents: total, dealAmountCents },
    );
  }
  return normalized;
}

function insertPlans(
  ctx: ServiceContext,
  accountId: number,
  dealId: number,
  plans: readonly NormalizedPlan[],
  now: string,
): void {
  const insert = ctx.db.prepare(
    `INSERT INTO payment_plans
      (account_id, deal_id, name, amount_cents, due_date, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const plan of plans) {
    insert.run(accountId, dealId, plan.name, plan.amountCents, plan.dueDate, now, now);
  }
}

export function getDealById(ctx: ServiceContext, accountId: number, dealId: number): Deal {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('dealId', dealId, '成交单 ID');
  return mapDeal(requireDealRow(ctx, account, id));
}

export function createDeal(ctx: ServiceContext, accountId: number, input: DealCreateInput): Deal {
  const account = assertId('accountId', accountId, '账号 ID');
  const customerId = assertId('customerId', input.customerId, '客户 ID');
  const customerRow = ctx.db
    .prepare('SELECT id, archived_at FROM customers WHERE id = ? AND account_id = ?')
    .get(customerId, account) as unknown as { id: number; archived_at: string | null } | undefined;
  if (customerRow === undefined) {
    throw notFoundError('客户不存在');
  }
  if (customerRow.archived_at !== null) {
    throw businessRuleError('CUSTOMER_ARCHIVED', '客户已归档，请先恢复后再操作');
  }
  const name = validateRequiredText('name', input.name, 100, '成交名称');
  const dealDate = validateDateOnly('dealDate', input.dealDate, '成交日期');
  validateNotAfterToday('dealDate', dealDate, ctx.clock.today(), '成交日期');
  const amountCents = validateCents('amountCents', input.amountCents, '成交金额');
  const remark =
    input.remark === undefined ? '' : validateFreeText('remark', input.remark, 1000, '备注');
  const rawPlans: readonly PaymentPlanInput[] =
    input.plans === undefined ? [{ amountCents, dueDate: dealDate, name: '' }] : input.plans;
  const plans = normalizePlans(rawPlans, amountCents);
  const now = ctx.clock.now().toISOString();

  const dealId = withTransaction(ctx.db, () => {
    const result = ctx.db
      .prepare(
        `INSERT INTO deals
          (account_id, customer_id, name, deal_date, amount_cents, remark, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      )
      .run(account, customerId, name, dealDate, amountCents, remark, now, now);
    const insertedDealId = Number(result.lastInsertRowid);
    insertPlans(ctx, account, insertedDealId, plans, now);
    ctx.db
      .prepare(
        `UPDATE customers SET stage = 'won', lost_reason = NULL, updated_at = ?
         WHERE id = ? AND account_id = ?`,
      )
      .run(now, customerId, account);
    return insertedDealId;
  });
  return getDealById(ctx, account, dealId);
}

export function updateDeal(
  ctx: ServiceContext,
  accountId: number,
  dealId: number,
  input: DealUpdateInput,
): Deal {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('dealId', dealId, '成交单 ID');
  const existing = requireDealRow(ctx, account, id);
  if (existing.status !== 'active') {
    throw businessRuleError('DEAL_VOIDED', '成交单已作废，不能编辑');
  }
  const customerRow = ctx.db
    .prepare('SELECT archived_at FROM customers WHERE id = ? AND account_id = ?')
    .get(Number(existing.customer_id), account) as unknown as
    { archived_at: string | null } | undefined;
  if (customerRow === undefined) {
    throw notFoundError('客户不存在');
  }
  if (customerRow.archived_at !== null) {
    throw businessRuleError('CUSTOMER_ARCHIVED', '客户已归档，请先恢复后再操作');
  }

  const name =
    input.name === undefined
      ? existing.name
      : validateRequiredText('name', input.name, 100, '成交名称');
  const dealDate =
    input.dealDate === undefined
      ? existing.deal_date
      : validateDateOnly('dealDate', input.dealDate, '成交日期');
  validateNotAfterToday('dealDate', dealDate, ctx.clock.today(), '成交日期');
  const newAmountCents =
    input.amountCents === undefined
      ? Number(existing.amount_cents)
      : validateCents('amountCents', input.amountCents, '成交金额');
  const remark =
    input.remark === undefined
      ? existing.remark
      : validateFreeText('remark', input.remark, 1000, '备注');

  const activePayments = getActivePaymentInputs(ctx, account, id);
  const totalPaidCents = activePayments.reduce((sum, payment) => sum + payment.amountCents, 0);
  if (newAmountCents < totalPaidCents) {
    throw businessRuleError(
      'DEAL_AMOUNT_BELOW_PAID',
      `成交金额不得小于累计已回款金额 ${formatCents(totalPaidCents)} 元`,
      { totalPaidCents },
    );
  }

  let plansToWrite: NormalizedPlan[] | undefined;
  if (input.plans !== undefined) {
    plansToWrite = normalizePlans(input.plans, newAmountCents);
  } else {
    const existingPlans = getPlanRows(ctx, account, id);
    const planTotal = existingPlans.reduce((sum, plan) => sum + Number(plan.amount_cents), 0);
    if (planTotal !== newAmountCents) {
      throw validationError(
        'plans',
        `修改成交金额后需同步调整回款计划，使计划合计（${formatCents(planTotal)} 元）等于成交金额（${formatCents(newAmountCents)} 元）`,
        { planTotalCents: planTotal, dealAmountCents: newAmountCents },
      );
    }
  }
  const now = ctx.clock.now().toISOString();

  withTransaction(ctx.db, () => {
    ctx.db
      .prepare(
        `UPDATE deals SET name = ?, deal_date = ?, amount_cents = ?, remark = ?, updated_at = ?
         WHERE id = ? AND account_id = ?`,
      )
      .run(name, dealDate, newAmountCents, remark, now, id, account);
    if (plansToWrite !== undefined) {
      ctx.db
        .prepare('DELETE FROM payment_plans WHERE account_id = ? AND deal_id = ?')
        .run(account, id);
      insertPlans(ctx, account, id, plansToWrite, now);
    }
  });
  return getDealById(ctx, account, id);
}

export function updateDealPlans(
  ctx: ServiceContext,
  accountId: number,
  dealId: number,
  plans: readonly PaymentPlanInput[],
): Deal {
  return updateDeal(ctx, accountId, dealId, { plans });
}

export function voidDeal(
  ctx: ServiceContext,
  accountId: number,
  dealId: number,
  options: VoidDealOptions = {},
): VoidDealResult {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('dealId', dealId, '成交单 ID');
  const existing = requireDealRow(ctx, account, id);
  if (existing.status !== 'active') {
    throw businessRuleError('DEAL_ALREADY_VOIDED', '成交单已作废');
  }
  const activePaymentRow = ctx.db
    .prepare(
      "SELECT COUNT(*) AS total FROM payment_records WHERE account_id = ? AND deal_id = ? AND status = 'active'",
    )
    .get(account, id) as unknown as { total: number };
  const activePaymentCount = Number(activePaymentRow.total);
  if (activePaymentCount > 0) {
    throw businessRuleError(
      'DEAL_HAS_ACTIVE_PAYMENTS',
      '成交单存在生效回款记录，禁止作废，请先作废相关回款记录',
      { activePaymentCount },
    );
  }

  const customerId = Number(existing.customer_id);
  const customerRow = ctx.db
    .prepare('SELECT id, stage FROM customers WHERE id = ? AND account_id = ?')
    .get(customerId, account) as unknown as { id: number; stage: CustomerStage } | undefined;
  if (customerRow === undefined) {
    throw notFoundError('客户不存在');
  }
  const remainingRow = ctx.db
    .prepare(
      `SELECT COUNT(*) AS total FROM deals
       WHERE account_id = ? AND customer_id = ? AND status = 'active' AND id <> ?`,
    )
    .get(account, customerId, id) as unknown as { total: number };
  const needsFallback = customerRow.stage === 'won' && Number(remainingRow.total) === 0;
  let fallbackStage: (typeof FALLBACK_STAGES)[number] | null = null;
  let fallbackLostReason: string | null = null;
  if (needsFallback) {
    if (options.fallbackStage === undefined || options.fallbackStage === null) {
      throw businessRuleError(
        'FALLBACK_STAGE_REQUIRED',
        '客户名下已无生效成交单，请选择客户回退阶段（跟进中/暂停/流失）',
        { allowedStages: [...FALLBACK_STAGES] },
      );
    }
    fallbackStage = validateEnum(
      'fallbackStage',
      options.fallbackStage,
      FALLBACK_STAGES,
      '回退阶段',
    );
    if (fallbackStage === 'lost') {
      if (options.fallbackLostReason === undefined || options.fallbackLostReason === null) {
        throw validationError('fallbackLostReason', '阶段为流失时必须填写流失原因');
      }
      fallbackLostReason = validateRequiredText(
        'fallbackLostReason',
        options.fallbackLostReason,
        500,
        '流失原因',
      );
    }
  }
  const now = ctx.clock.now().toISOString();

  const unlinkedExpenseCount = withTransaction(ctx.db, () => {
    ctx.db
      .prepare(
        `UPDATE deals SET status = 'voided', voided_at = ?, updated_at = ?
         WHERE id = ? AND account_id = ? AND status = 'active'`,
      )
      .run(now, now, id, account);
    const unlinkResult = ctx.db
      .prepare(
        'UPDATE expenses SET deal_id = NULL, updated_at = ? WHERE account_id = ? AND deal_id = ?',
      )
      .run(now, account, id);
    if (fallbackStage !== null) {
      ctx.db
        .prepare(
          'UPDATE customers SET stage = ?, lost_reason = ?, updated_at = ? WHERE id = ? AND account_id = ?',
        )
        .run(fallbackStage, fallbackLostReason, now, customerId, account);
    }
    return Number(unlinkResult.changes);
  });

  return {
    deal: getDealById(ctx, account, id),
    customer: getCustomer(ctx, account, customerId),
    unlinkedExpenseCount,
  };
}

export function getDealDetail(ctx: ServiceContext, accountId: number, dealId: number): DealDetail {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('dealId', dealId, '成交单 ID');
  const deal = mapDeal(requireDealRow(ctx, account, id));
  const planRows = getPlanRows(ctx, account, id);
  const activePayments = getActivePaymentInputs(ctx, account, id);
  const ledger = buildDealLedger({
    dealId: deal.id,
    dealAmountCents: deal.amountCents,
    plans: planRows.map((row) => ({
      id: Number(row.id),
      name: row.name,
      amountCents: Number(row.amount_cents),
      dueDate: row.due_date,
      createdAt: row.created_at,
    })),
    activePayments,
    today: ctx.clock.today(),
  });
  const lastPlan = planRows[planRows.length - 1];
  const expenseRows = ctx.db
    .prepare(
      "SELECT amount_cents FROM expenses WHERE account_id = ? AND deal_id = ? AND status = 'active'",
    )
    .all(account, id) as unknown as Array<{ amount_cents: number }>;
  const associatedExpenseCents = sumCents(expenseRows.map((row) => Number(row.amount_cents)));
  return {
    deal,
    expectedSettleDate: lastPlan === undefined ? null : lastPlan.due_date,
    ledger,
    associatedExpenseCents,
    netContributionCents: ledger.totalPaidCents - associatedExpenseCents,
  };
}

export function getDealLedger(ctx: ServiceContext, accountId: number, dealId: number): DealLedger {
  return getDealDetail(ctx, accountId, dealId).ledger;
}

export function listDealOptions(ctx: ServiceContext, accountId: number) {
  const account = assertId('accountId', accountId, '账号 ID');
  const rows = ctx.db
    .prepare(
      `SELECT d.id, d.name, d.customer_id, c.name AS customer_name, d.deal_date, d.amount_cents
       FROM deals d
       JOIN customers c ON c.id = d.customer_id AND c.account_id = d.account_id
       WHERE d.account_id = ? AND d.status = 'active'
       ORDER BY d.deal_date DESC, d.id DESC`,
    )
    .all(account) as unknown as Array<{
    id: number;
    name: string;
    customer_id: number;
    customer_name: string;
    deal_date: string;
    amount_cents: number;
  }>;
  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    customerId: Number(row.customer_id),
    customerName: row.customer_name,
    dealDate: row.deal_date,
    amountCents: Number(row.amount_cents),
  }));
}
