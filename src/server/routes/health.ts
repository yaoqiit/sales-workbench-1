import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { ok, type HealthData } from '../../shared/api';
import type { Clock } from '../../shared/date';

export interface HealthRouteOptions {
  db: DatabaseSync;
  clock: Clock;
}

export function registerHealthRoutes(app: FastifyInstance, options: HealthRouteOptions): void {
  app.get('/api/health', async () => {
    options.db.prepare('SELECT 1 AS ok').get();
    return ok<HealthData>({
      status: 'ok',
      service: 'sales-workbench',
      database: 'ok',
      serverTime: options.clock.now().toISOString(),
    });
  });
}
