import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { fail } from '../shared/api';
import { createSystemClock, type Clock } from '../shared/date';
import { AppError } from './errors';
import { registerAuthRoutes } from './routes/auth';
import { registerContactRoutes } from './routes/contacts';
import { registerCustomerRoutes } from './routes/customers';
import { registerDealRoutes } from './routes/deals';
import { registerExpenseRoutes } from './routes/expenses';
import { registerFollowUpRoutes } from './routes/followUps';
import { registerHealthRoutes } from './routes/health';
import { registerMaterialRoutes } from './routes/materials';
import { registerPaymentRoutes } from './routes/payments';
import { registerStatsRoutes } from './routes/stats';
import { registerTagRoutes } from './routes/tags';
import { registerWorkbenchRoutes } from './routes/workbench';
import type { ServiceContext } from './services/context';

export interface BuildAppOptions {
  db: DatabaseSync;
  clock?: Clock;
  clientDistDir?: string | null;
  uploadDir?: string;
  secureCookies?: boolean;
  autoLogin?: boolean;
}

function getValidationErrors(error: unknown): unknown {
  if (typeof error === 'object' && error !== null && 'validation' in error) {
    return (error as { validation?: unknown }).validation;
  }
  return undefined;
}

function isApiRequest(url: string): boolean {
  const pathname = url.split('?')[0] ?? '/';
  return pathname === '/api' || pathname.startsWith('/api/');
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const clock = options.clock ?? createSystemClock();
  const app = Fastify({ logger: false });
  const clientDistDir =
    options.clientDistDir === null
      ? null
      : (options.clientDistDir ?? resolve(process.cwd(), 'dist', 'client'));
  const hasClientIndex = clientDistDir !== null && existsSync(resolve(clientDistDir, 'index.html'));
  const uploadDir = options.uploadDir ?? resolve(process.cwd(), 'data', 'uploads');

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send(fail(error.code, error.message, error.details));
    }
    const validation = getValidationErrors(error);
    if (validation !== undefined) {
      return reply.status(400).send(fail('VALIDATION_ERROR', '请求参数不合法', validation));
    }
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 'FST_ERR_CTP_BODY_TOO_LARGE'
    ) {
      return reply.status(413).send(fail('FILE_TOO_LARGE', '文件大小不能超过 10MB'));
    }
    app.log.error({ err: error }, 'unhandled error');
    return reply.status(500).send(fail('INTERNAL_ERROR', '服务器内部错误'));
  });

  if (clientDistDir !== null && existsSync(clientDistDir)) {
    await app.register(fastifyStatic, { root: clientDistDir });
  }

  app.setNotFoundHandler((request, reply) => {
    const acceptsHtml = request.headers.accept?.includes('text/html') ?? false;
    if (hasClientIndex && request.method === 'GET' && acceptsHtml && !isApiRequest(request.url)) {
      return reply.sendFile('index.html');
    }
    return reply.status(404).send(fail('NOT_FOUND', '资源不存在'));
  });

  registerHealthRoutes(app, { db: options.db, clock });
  const ctx: ServiceContext = { db: options.db, clock };
  registerAuthRoutes(app, {
    ctx,
    secureCookies: options.secureCookies ?? false,
    autoLogin: options.autoLogin ?? false,
  });
  registerCustomerRoutes(app, { ctx });
  registerContactRoutes(app, { ctx });
  registerDealRoutes(app, { ctx });
  registerPaymentRoutes(app, { ctx });
  registerExpenseRoutes(app, { ctx });
  registerFollowUpRoutes(app, { ctx });
  registerWorkbenchRoutes(app, { ctx });
  registerMaterialRoutes(app, { ctx, uploadDir });
  registerStatsRoutes(app, { ctx });
  registerTagRoutes(app, { ctx });

  return app;
}
