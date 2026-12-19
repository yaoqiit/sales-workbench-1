import type { FastifyInstance } from 'fastify';
import { ok, type ContributionPeriod } from '../../shared/api';
import { requireAuth } from '../auth/guard';
import type { ServiceContext } from '../services/context';
import { getStatsReport } from '../services/stats';
import { asObjectBody, parseOptionalStringQuery } from './params';

export interface StatsRouteOptions {
  ctx: ServiceContext;
}

export function registerStatsRoutes(app: FastifyInstance, options: StatsRouteOptions): void {
  const ctx = options.ctx;

  app.get('/api/stats/report', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const raw = asObjectBody(request.query);
    const month = parseOptionalStringQuery('month', raw.month);
    const period = parseOptionalStringQuery('period', raw.period);
    const data = getStatsReport(ctx, session.account.id, {
      month,
      period: period as ContributionPeriod | undefined,
    });
    reply.header('cache-control', 'no-store');
    return ok(data);
  });
}
