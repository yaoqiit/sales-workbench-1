import type { FastifyInstance } from 'fastify';
import { ok } from '../../shared/api';
import { requireAuth } from '../auth/guard';
import type { ServiceContext } from '../services/context';
import {
  createFollowUp,
  deleteFollowUp,
  listFollowUps,
  updateFollowUp,
  type FollowUpCreateInput,
  type FollowUpUpdateInput,
} from '../services/followUps';
import { asObjectBody, parseIdParam } from './params';

export interface FollowUpRouteOptions {
  ctx: ServiceContext;
}

export function registerFollowUpRoutes(
  app: FastifyInstance,
  options: FollowUpRouteOptions,
): void {
  const ctx = options.ctx;

  app.get('/api/customers/:customerId/follow-ups', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const customerId = parseIdParam(
      'customerId',
      asObjectBody(request.params).customerId,
      '客户 ID',
    );
    const data = listFollowUps(ctx, session.account.id, customerId);
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.post('/api/customers/:customerId/follow-ups', async (request) => {
    const session = requireAuth(ctx, request);
    const customerId = parseIdParam(
      'customerId',
      asObjectBody(request.params).customerId,
      '客户 ID',
    );
    const body = asObjectBody(request.body);
    const created = createFollowUp(
      ctx,
      session.account.id,
      customerId,
      body as unknown as FollowUpCreateInput,
    );
    return ok(created);
  });

  app.patch('/api/follow-ups/:id', async (request) => {
    const session = requireAuth(ctx, request);
    const followUpId = parseIdParam('followUpId', asObjectBody(request.params).id, '跟进记录 ID');
    const body = asObjectBody(request.body);
    const updated = updateFollowUp(
      ctx,
      session.account.id,
      followUpId,
      body as unknown as FollowUpUpdateInput,
    );
    return ok(updated);
  });

  app.delete('/api/follow-ups/:id', async (request) => {
    const session = requireAuth(ctx, request);
    const followUpId = parseIdParam('followUpId', asObjectBody(request.params).id, '跟进记录 ID');
    deleteFollowUp(ctx, session.account.id, followUpId);
    return ok({ deleted: true as const });
  });
}
