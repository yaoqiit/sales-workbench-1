import type { FastifyInstance } from 'fastify';
import {
  ok,
  type DealCustomerListQuery,
  type DealListQuery,
  type VoidDealInput,
} from '../../shared/api';
import type { DealStatus } from '../../shared/domain';
import { requireAuth } from '../auth/guard';
import type { ServiceContext } from '../services/context';
import { getDealDetailView, listDealCustomers, listDeals } from '../services/dealQueries';
import {
  createDeal,
  listDealOptions,
  updateDeal,
  voidDeal,
  type DealCreateInput,
  type DealUpdateInput,
} from '../services/deals';
import {
  asObjectBody,
  parseIdParam,
  parseOptionalBooleanQuery,
  parseOptionalIntegerQuery,
  parseOptionalStringQuery,
} from './params';

export interface DealRouteOptions {
  ctx: ServiceContext;
}

function getDealIdParam(params: unknown): number {
  return parseIdParam('dealId', asObjectBody(params).id, '成交单 ID');
}

function parseDealCustomerQuery(raw: Record<string, unknown>): DealCustomerListQuery {
  const query: DealCustomerListQuery = {};
  const keyword = parseOptionalStringQuery('keyword', raw.keyword);
  if (keyword !== undefined) query.keyword = keyword;
  const paymentStatus = parseOptionalStringQuery('paymentStatus', raw.paymentStatus);
  if (paymentStatus !== undefined)
    query.paymentStatus = paymentStatus as DealCustomerListQuery['paymentStatus'];
  const hasOverdue = parseOptionalBooleanQuery('hasOverdue', raw.hasOverdue, '是否有逾期');
  if (hasOverdue !== undefined) query.hasOverdue = hasOverdue;
  const dealDateFrom = parseOptionalStringQuery('dealDateFrom', raw.dealDateFrom);
  if (dealDateFrom !== undefined) query.dealDateFrom = dealDateFrom;
  const dealDateTo = parseOptionalStringQuery('dealDateTo', raw.dealDateTo);
  if (dealDateTo !== undefined) query.dealDateTo = dealDateTo;
  const sortBy = parseOptionalStringQuery('sortBy', raw.sortBy);
  if (sortBy !== undefined) query.sortBy = sortBy as DealCustomerListQuery['sortBy'];
  const sortOrder = parseOptionalStringQuery('sortOrder', raw.sortOrder);
  if (sortOrder !== undefined) query.sortOrder = sortOrder as DealCustomerListQuery['sortOrder'];
  const page = parseOptionalIntegerQuery('page', raw.page, '页码');
  if (page !== undefined) query.page = page;
  const pageSize = parseOptionalIntegerQuery('pageSize', raw.pageSize, '每页条数');
  if (pageSize !== undefined) query.pageSize = pageSize;
  return query;
}

function parseDealListQuery(raw: Record<string, unknown>): DealListQuery {
  const query: DealListQuery = {};
  const customerId = parseOptionalIntegerQuery('customerId', raw.customerId, '客户 ID');
  if (customerId !== undefined) query.customerId = customerId;
  const status = parseOptionalStringQuery('status', raw.status);
  if (status !== undefined) query.status = status as DealStatus;
  const keyword = parseOptionalStringQuery('keyword', raw.keyword);
  if (keyword !== undefined) query.keyword = keyword;
  const sortBy = parseOptionalStringQuery('sortBy', raw.sortBy);
  if (sortBy !== undefined) query.sortBy = sortBy as DealListQuery['sortBy'];
  const sortOrder = parseOptionalStringQuery('sortOrder', raw.sortOrder);
  if (sortOrder !== undefined) query.sortOrder = sortOrder as DealListQuery['sortOrder'];
  const page = parseOptionalIntegerQuery('page', raw.page, '页码');
  if (page !== undefined) query.page = page;
  const pageSize = parseOptionalIntegerQuery('pageSize', raw.pageSize, '每页条数');
  if (pageSize !== undefined) query.pageSize = pageSize;
  return query;
}

export function registerDealRoutes(app: FastifyInstance, options: DealRouteOptions): void {
  const ctx = options.ctx;

  app.get('/api/deals/customers', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const query = parseDealCustomerQuery(asObjectBody(request.query));
    const data = listDealCustomers(ctx, session.account.id, query);
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.get('/api/deals/options', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const data = listDealOptions(ctx, session.account.id);
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.get('/api/deals', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const query = parseDealListQuery(asObjectBody(request.query));
    const data = listDeals(ctx, session.account.id, query);
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.post('/api/deals', async (request) => {
    const session = requireAuth(ctx, request);
    const body = asObjectBody(request.body);
    const deal = createDeal(ctx, session.account.id, body as unknown as DealCreateInput);
    return ok(deal);
  });

  app.get('/api/deals/:id', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const dealId = getDealIdParam(request.params);
    const data = getDealDetailView(ctx, session.account.id, dealId);
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.patch('/api/deals/:id', async (request) => {
    const session = requireAuth(ctx, request);
    const dealId = getDealIdParam(request.params);
    const body = asObjectBody(request.body);
    const deal = updateDeal(ctx, session.account.id, dealId, body as unknown as DealUpdateInput);
    return ok(deal);
  });

  app.post('/api/deals/:id/void', async (request) => {
    const session = requireAuth(ctx, request);
    const dealId = getDealIdParam(request.params);
    const body = asObjectBody(request.body) as unknown as VoidDealInput;
    const result = voidDeal(ctx, session.account.id, dealId, {
      fallbackStage: body.fallbackStage,
      fallbackLostReason: body.fallbackLostReason,
    });
    return ok(result);
  });
}
