import type { FastifyInstance } from 'fastify';
import { ok, type CustomerDetailData, type CustomerListQuery } from '../../shared/api';
import type { CustomerIntention, CustomerSource, CustomerStage } from '../../shared/domain';
import { requireAuth } from '../auth/guard';
import type { ContactCreateInput } from '../services/contacts';
import type { ServiceContext } from '../services/context';
import {
  archiveCustomer,
  checkCustomerDuplicates,
  createCustomer,
  getCustomerArchiveCheck,
  getCustomerDetail,
  listCustomerOptions,
  listCustomers,
  restoreCustomer,
  updateCustomer,
  type CustomerCreateInput,
  type CustomerUpdateInput,
} from '../services/customers';
import { createContact, listContacts } from '../services/contacts';
import { listCustomerDeals } from '../services/dealQueries';
import { getCustomerCumulativeMetrics } from '../services/stats';
import {
  asObjectBody,
  parseIdParam,
  parseOptionalBooleanQuery,
  parseOptionalIntegerQuery,
  parseOptionalStringQuery,
} from './params';

export interface CustomerRouteOptions {
  ctx: ServiceContext;
}

function parseCustomerListQuery(raw: Record<string, unknown>): CustomerListQuery {
  const query: CustomerListQuery = {};
  const keyword = parseOptionalStringQuery('keyword', raw.keyword);
  if (keyword !== undefined) query.keyword = keyword;
  const stage = parseOptionalStringQuery('stage', raw.stage);
  if (stage !== undefined) query.stage = stage as CustomerStage;
  const intention = parseOptionalStringQuery('intention', raw.intention);
  if (intention !== undefined) query.intention = intention as CustomerIntention;
  const source = parseOptionalStringQuery('source', raw.source);
  if (source !== undefined) query.source = source as CustomerSource;
  const tagId = parseOptionalIntegerQuery('tagId', raw.tagId, '标签 ID');
  if (tagId !== undefined) query.tagId = tagId;
  const archived = parseOptionalBooleanQuery('archived', raw.archived, '归档状态筛选');
  if (archived !== undefined) query.archived = archived;
  const sortBy = parseOptionalStringQuery('sortBy', raw.sortBy);
  if (sortBy !== undefined) query.sortBy = sortBy as CustomerListQuery['sortBy'];
  const sortOrder = parseOptionalStringQuery('sortOrder', raw.sortOrder);
  if (sortOrder !== undefined) query.sortOrder = sortOrder as CustomerListQuery['sortOrder'];
  const page = parseOptionalIntegerQuery('page', raw.page, '页码');
  if (page !== undefined) query.page = page;
  const pageSize = parseOptionalIntegerQuery('pageSize', raw.pageSize, '每页条数');
  if (pageSize !== undefined) query.pageSize = pageSize;
  return query;
}

function getCustomerIdParam(params: unknown): number {
  const record = asObjectBody(params);
  return parseIdParam('customerId', record.id, '客户 ID');
}

export function registerCustomerRoutes(app: FastifyInstance, options: CustomerRouteOptions): void {
  const ctx = options.ctx;

  app.get('/api/customers', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const query = parseCustomerListQuery(asObjectBody(request.query));
    const data = listCustomers(ctx, session.account.id, query);
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.get('/api/customers/options', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const data = listCustomerOptions(ctx, session.account.id);
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.post('/api/customers/duplicate-check', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const body = asObjectBody(request.body);
    const data = checkCustomerDuplicates(ctx, session.account.id, {
      name: typeof body.name === 'string' ? body.name : undefined,
      phone:
        typeof body.phone === 'string' || body.phone === null
          ? (body.phone as string | null)
          : undefined,
      excludeCustomerId:
        typeof body.excludeCustomerId === 'number' ? body.excludeCustomerId : undefined,
    });
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.post('/api/customers', async (request) => {
    const session = requireAuth(ctx, request);
    const body = asObjectBody(request.body);
    const customer = createCustomer(
      ctx,
      session.account.id,
      body as unknown as CustomerCreateInput,
    );
    return ok(customer);
  });

  app.get('/api/customers/:id', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const customerId = getCustomerIdParam(request.params);
    const detail = getCustomerDetail(ctx, session.account.id, customerId);
    const metrics = getCustomerCumulativeMetrics(ctx, session.account.id, customerId);
    const data: CustomerDetailData = { ...detail, metrics };
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.get('/api/customers/:id/metrics', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const customerId = getCustomerIdParam(request.params);
    const data = getCustomerCumulativeMetrics(ctx, session.account.id, customerId);
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.get('/api/customers/:id/deals', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const customerId = getCustomerIdParam(request.params);
    const data = listCustomerDeals(ctx, session.account.id, customerId);
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.patch('/api/customers/:id', async (request) => {
    const session = requireAuth(ctx, request);
    const customerId = getCustomerIdParam(request.params);
    const body = asObjectBody(request.body);
    const customer = updateCustomer(
      ctx,
      session.account.id,
      customerId,
      body as unknown as CustomerUpdateInput,
    );
    return ok(customer);
  });

  app.get('/api/customers/:id/archive-check', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const customerId = getCustomerIdParam(request.params);
    const data = getCustomerArchiveCheck(ctx, session.account.id, customerId);
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.post('/api/customers/:id/archive', async (request) => {
    const session = requireAuth(ctx, request);
    const customerId = getCustomerIdParam(request.params);
    const customer = archiveCustomer(ctx, session.account.id, customerId);
    return ok(customer);
  });

  app.post('/api/customers/:id/restore', async (request) => {
    const session = requireAuth(ctx, request);
    const customerId = getCustomerIdParam(request.params);
    const customer = restoreCustomer(ctx, session.account.id, customerId);
    return ok(customer);
  });

  app.get('/api/customers/:id/contacts', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const customerId = getCustomerIdParam(request.params);
    const contacts = listContacts(ctx, session.account.id, customerId);
    reply.header('cache-control', 'no-store');
    return ok(contacts);
  });

  app.post('/api/customers/:id/contacts', async (request) => {
    const session = requireAuth(ctx, request);
    const customerId = getCustomerIdParam(request.params);
    const body = asObjectBody(request.body);
    const contact = createContact(
      ctx,
      session.account.id,
      customerId,
      body as unknown as ContactCreateInput,
    );
    return ok(contact);
  });
}
