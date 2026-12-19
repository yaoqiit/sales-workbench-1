import type { FastifyInstance } from 'fastify';
import { ok, type ExpenseListQuery } from '../../shared/api';
import { requireAuth } from '../auth/guard';
import type { ServiceContext } from '../services/context';
import {
  createExpense,
  getExpenseView,
  listExpenseViews,
  restoreExpense,
  updateExpense,
  voidExpense,
  type ExpenseCreateInput,
  type ExpenseUpdateInput,
} from '../services/expenses';
import {
  asObjectBody,
  parseIdParam,
  parseOptionalIntegerQuery,
  parseOptionalStringQuery,
} from './params';

export interface ExpenseRouteOptions {
  ctx: ServiceContext;
}

function getExpenseIdParam(params: unknown): number {
  return parseIdParam('expenseId', asObjectBody(params).id, '费用记录 ID');
}

function parseExpenseListQuery(raw: Record<string, unknown>): ExpenseListQuery {
  const query: ExpenseListQuery = {};
  const dateFrom = parseOptionalStringQuery('dateFrom', raw.dateFrom);
  if (dateFrom !== undefined) query.dateFrom = dateFrom;
  const dateTo = parseOptionalStringQuery('dateTo', raw.dateTo);
  if (dateTo !== undefined) query.dateTo = dateTo;
  const category = parseOptionalStringQuery('category', raw.category);
  if (category !== undefined) query.category = category as ExpenseListQuery['category'];
  const customerId = parseOptionalIntegerQuery('customerId', raw.customerId, '客户 ID');
  if (customerId !== undefined) query.customerId = customerId;
  const dealId = parseOptionalIntegerQuery('dealId', raw.dealId, '成交单 ID');
  if (dealId !== undefined) query.dealId = dealId;
  const payer = parseOptionalStringQuery('payer', raw.payer);
  if (payer !== undefined) query.payer = payer as ExpenseListQuery['payer'];
  const reimbursementStatus = parseOptionalStringQuery(
    'reimbursementStatus',
    raw.reimbursementStatus,
  );
  if (reimbursementStatus !== undefined) {
    query.reimbursementStatus = reimbursementStatus as ExpenseListQuery['reimbursementStatus'];
  }
  const attribution = parseOptionalStringQuery('attribution', raw.attribution);
  if (attribution !== undefined) {
    query.attribution = attribution as ExpenseListQuery['attribution'];
  }
  const status = parseOptionalStringQuery('status', raw.status);
  if (status !== undefined) query.status = status as ExpenseListQuery['status'];
  const keyword = parseOptionalStringQuery('keyword', raw.keyword);
  if (keyword !== undefined) query.keyword = keyword;
  const sortBy = parseOptionalStringQuery('sortBy', raw.sortBy);
  if (sortBy !== undefined) query.sortBy = sortBy as ExpenseListQuery['sortBy'];
  const sortOrder = parseOptionalStringQuery('sortOrder', raw.sortOrder);
  if (sortOrder !== undefined) query.sortOrder = sortOrder as ExpenseListQuery['sortOrder'];
  const page = parseOptionalIntegerQuery('page', raw.page, '页码');
  if (page !== undefined) query.page = page;
  const pageSize = parseOptionalIntegerQuery('pageSize', raw.pageSize, '每页条数');
  if (pageSize !== undefined) query.pageSize = pageSize;
  return query;
}

export function registerExpenseRoutes(app: FastifyInstance, options: ExpenseRouteOptions): void {
  const ctx = options.ctx;

  app.get('/api/expenses', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const query = parseExpenseListQuery(asObjectBody(request.query));
    const data = listExpenseViews(ctx, session.account.id, query);
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.post('/api/expenses', async (request) => {
    const session = requireAuth(ctx, request);
    const body = asObjectBody(request.body);
    const created = createExpense(
      ctx,
      session.account.id,
      body as unknown as ExpenseCreateInput,
    );
    return ok(getExpenseView(ctx, session.account.id, created.id));
  });

  app.get('/api/expenses/:id', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const expenseId = getExpenseIdParam(request.params);
    const data = getExpenseView(ctx, session.account.id, expenseId);
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.patch('/api/expenses/:id', async (request) => {
    const session = requireAuth(ctx, request);
    const expenseId = getExpenseIdParam(request.params);
    const body = asObjectBody(request.body);
    const updated = updateExpense(
      ctx,
      session.account.id,
      expenseId,
      body as unknown as ExpenseUpdateInput,
    );
    return ok(getExpenseView(ctx, session.account.id, updated.id));
  });

  app.post('/api/expenses/:id/void', async (request) => {
    const session = requireAuth(ctx, request);
    const expenseId = getExpenseIdParam(request.params);
    const voided = voidExpense(ctx, session.account.id, expenseId);
    return ok(getExpenseView(ctx, session.account.id, voided.id));
  });

  app.post('/api/expenses/:id/restore', async (request) => {
    const session = requireAuth(ctx, request);
    const expenseId = getExpenseIdParam(request.params);
    const restored = restoreExpense(ctx, session.account.id, expenseId);
    return ok(getExpenseView(ctx, session.account.id, restored.id));
  });
}
