import type { FastifyInstance } from 'fastify';
import { ok } from '../../shared/api';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  getSessionToken,
  requireAuth,
} from '../auth/guard';
import {
  autoLogin,
  changePassword,
  login,
  logout,
  resolveSession,
  SESSION_TTL_MS,
} from '../services/auth';
import type { ServiceContext } from '../services/context';

export interface AuthRouteOptions {
  ctx: ServiceContext;
  secureCookies?: boolean;
  autoLogin?: boolean;
}

function asObjectBody(body: unknown): Record<string, unknown> {
  if (typeof body === 'object' && body !== null && !Array.isArray(body)) {
    return body as Record<string, unknown>;
  }
  return {};
}

export function registerAuthRoutes(app: FastifyInstance, options: AuthRouteOptions): void {
  const secure = options.secureCookies ?? false;

  app.post('/api/auth/login', async (request, reply) => {
    const body = asObjectBody(request.body);
    const result = await login(options.ctx, {
      username: body.username,
      password: body.password,
    });
    reply.header('cache-control', 'no-store');
    reply.header('set-cookie', buildSessionCookie(result.token, SESSION_TTL_MS / 1000, secure));
    return ok({ account: result.account, expiresAt: result.expiresAt });
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const token = getSessionToken(request);
    logout(options.ctx, token);
    reply.header('cache-control', 'no-store');
    reply.header('set-cookie', buildClearSessionCookie(secure));
    return ok({ loggedOut: true as const });
  });

  app.get('/api/auth/me', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    if (options.autoLogin === true) {
      const token = getSessionToken(request);
      if (token !== undefined) {
        try {
          const session = resolveSession(options.ctx, token);
          return ok({ account: session.account, expiresAt: session.expiresAt });
        } catch {
          // 会话无效，落入自动登录
        }
      }
      const result = autoLogin(options.ctx);
      if (result !== undefined) {
        reply.header('set-cookie', buildSessionCookie(result.token, SESSION_TTL_MS / 1000, secure));
        return ok({ account: result.account, expiresAt: result.expiresAt });
      }
    }
    const session = requireAuth(options.ctx, request);
    return ok({ account: session.account, expiresAt: session.expiresAt });
  });

  app.post('/api/auth/change-password', async (request, reply) => {
    const session = requireAuth(options.ctx, request);
    const body = asObjectBody(request.body);
    await changePassword(options.ctx, session.account.id, session.tokenHash, {
      oldPassword: body.oldPassword,
      newPassword: body.newPassword,
    });
    reply.header('cache-control', 'no-store');
    return ok({ changed: true as const });
  });
}
