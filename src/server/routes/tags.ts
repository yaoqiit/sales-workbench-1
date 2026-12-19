import type { FastifyInstance } from 'fastify';
import { ok } from '../../shared/api';
import { requireAuth } from '../auth/guard';
import type { ServiceContext } from '../services/context';
import { createTag, listTags } from '../services/tags';
import { asObjectBody } from './params';

export interface TagRouteOptions {
  ctx: ServiceContext;
}

export function registerTagRoutes(app: FastifyInstance, options: TagRouteOptions): void {
  const ctx = options.ctx;

  app.get('/api/tags', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const tags = listTags(ctx, session.account.id);
    reply.header('cache-control', 'no-store');
    return ok(tags);
  });

  app.post('/api/tags', async (request) => {
    const session = requireAuth(ctx, request);
    const body = asObjectBody(request.body);
    const tag = createTag(ctx, session.account.id, { name: body.name as string });
    return ok(tag);
  });
}
