import type { FastifyInstance } from 'fastify';
import { ok, type PaymentListQuery } from '../../shared/api';
import { requireAuth } from '../auth/guard';
import type { ServiceContext } from '../services/context';
import { getOverduePaymentReminders, getUpcomingPaymentReminders } from '../services/dashboard';
import {
  createPayment,
  getPaymentView,
  listPayments,
  restorePayment,
  updatePayment,
  voidPayment,
  type PaymentCreateInput,
  type PaymentUpdateInput,
} from '../services/payments';
import {
  asObjectBody,
  parseIdParam,
  parseOptionalIntegerQuery,
  parseOptionalStringQuery,
} from './params';

export interface PaymentRouteOptions {
  ctx: ServiceContext;
}

function getPaymentIdParam(params: unknown): number {
  return parseIdParam('paymentId', asObjectBody(params).id, '回款记录 ID');
}

function parsePaymentListQuery(raw: Record<string, unknown>): PaymentListQuery {
  const query: PaymentListQuery = {};
  const dateFrom = parseOptionalStringQuery('dateFrom', raw.dateFrom);
  if (dateFrom !== undefined) query.dateFrom = dateFrom;
  const dateTo = parseOptionalStringQuery('dateTo', raw.dateTo);
  if (dateTo !== undefined) query.dateTo = dateTo;
  const customerId = parseOptionalIntegerQuery('customerId', raw.customerId, '客户 ID');
  if (customerId !== undefined) query.customerId = customerId;
  const dealId = parseOptionalIntegerQuery('dealId', raw.dealId, '成交单 ID');
  if (dealId !== undefined) query.dealId = dealId;
  const method = parseOptionalStringQuery('method', raw.method);
  if (method !== undefined) query.method = method as PaymentListQuery['method'];
  const status = parseOptionalStringQuery('status', raw.status);
  if (status !== undefined) query.status = status as PaymentListQuery['status'];
  const sortBy = parseOptionalStringQuery('sortBy', raw.sortBy);
  if (sortBy !== undefined) query.sortBy = sortBy as PaymentListQuery['sortBy'];
  const sortOrder = parseOptionalStringQuery('sortOrder', raw.sortOrder);
  if (sortOrder !== undefined) query.sortOrder = sortOrder as PaymentListQuery['sortOrder'];
  const page = parseOptionalIntegerQuery('page', raw.page, '页码');
  if (page !== undefined) query.page = page;
  const pageSize = parseOptionalIntegerQuery('pageSize', raw.pageSize, '每页条数');
  if (pageSize !== undefined) query.pageSize = pageSize;
  return query;
}

export function registerPaymentRoutes(app: FastifyInstance, options: PaymentRouteOptions): void {
  const ctx = options.ctx;

  app.get('/api/payments/reminders/upcoming', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const raw = asObjectBody(request.query);
    const days = parseOptionalIntegerQuery('days', raw.days, '查询天数') ?? 7;
    const data = getUpcomingPaymentReminders(ctx, session.account.id, days);
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.get('/api/payments/reminders/overdue', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const data = getOverduePaymentReminders(ctx, session.account.id);
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.get('/api/payments', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const query = parsePaymentListQuery(asObjectBody(request.query));
    const data = listPayments(ctx, session.account.id, query);
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.post('/api/payments', async (request) => {
    const session = requireAuth(ctx, request);
    const body = asObjectBody(request.body);
    const created = createPayment(ctx, session.account.id, body as unknown as PaymentCreateInput);
    return ok(getPaymentView(ctx, session.account.id, created.id));
  });

  app.get('/api/payments/:id', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const paymentId = getPaymentIdParam(request.params);
    const data = getPaymentView(ctx, session.account.id, paymentId);
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.patch('/api/payments/:id', async (request) => {
    const session = requireAuth(ctx, request);
    const paymentId = getPaymentIdParam(request.params);
    const body = asObjectBody(request.body);
    const updated = updatePayment(
      ctx,
      session.account.id,
      paymentId,
      body as unknown as PaymentUpdateInput,
    );
    return ok(getPaymentView(ctx, session.account.id, updated.id));
  });

  app.post('/api/payments/:id/void', async (request) => {
    const session = requireAuth(ctx, request);
    const paymentId = getPaymentIdParam(request.params);
    const voided = voidPayment(ctx, session.account.id, paymentId);
    return ok(getPaymentView(ctx, session.account.id, voided.id));
  });

  app.post('/api/payments/:id/restore', async (request) => {
    const session = requireAuth(ctx, request);
    const paymentId = getPaymentIdParam(request.params);
    const restored = restorePayment(ctx, session.account.id, paymentId);
    return ok(getPaymentView(ctx, session.account.id, restored.id));
  });
}
