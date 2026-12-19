import type { FastifyInstance } from 'fastify';
import { ok } from '../../shared/api';
import { requireAuth } from '../auth/guard';
import type { ServiceContext } from '../services/context';
import { getWorkbenchData } from '../services/workbench';
import { asObjectBody, parseOptionalStringQuery } from './params';

export interface WorkbenchRouteOptions {
  ctx: ServiceContext;
}

export function registerWorkbenchRoutes(
  app: FastifyInstance,
  options: WorkbenchRouteOptions,
): void {
  const ctx = options.ctx;

  app.get('/api/workbench', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const raw = asObjectBody(request.query);
    const month = parseOptionalStringQuery('month', raw.month);
    const data = getWorkbenchData(ctx, session.account.id, month);
    reply.header('cache-control', 'no-store');
    return ok(data);
  });
}
