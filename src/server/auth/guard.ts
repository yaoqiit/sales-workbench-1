import type { FastifyRequest } from 'fastify';
import type { Account } from '../../shared/domain';
import { unauthorizedError } from '../errors';
import { resolveSession, SESSION_COOKIE_NAME, SESSION_TTL_MS } from '../services/auth';
import type { ServiceContext } from '../services/context';

export interface AuthenticatedSession {
  account: Account;
  expiresAt: string;
  token: string;
  tokenHash: string;
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (typeof header !== 'string' || header === '') {
    return cookies;
  }
  for (const segment of header.split(';')) {
    const index = segment.indexOf('=');
    if (index <= 0) {
      continue;
    }
    const name = segment.slice(0, index).trim();
    const rawValue = segment.slice(index + 1).trim();
    if (name === '') {
      continue;
    }
    try {
      cookies[name] = decodeURIComponent(rawValue);
    } catch {
      cookies[name] = rawValue;
    }
  }
  return cookies;
}

export function getSessionToken(request: FastifyRequest): string | undefined {
  const cookies = parseCookieHeader(request.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  return typeof token === 'string' && token !== '' ? token : undefined;
}

export function buildSessionCookie(
  token: string,
  maxAgeSeconds: number = SESSION_TTL_MS / 1000,
  secure: boolean = false,
): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(maxAgeSeconds)}`,
  ];
  if (secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function buildClearSessionCookie(secure: boolean = false): string {
  const parts = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function requireAuth(ctx: ServiceContext, request: FastifyRequest): AuthenticatedSession {
  const token = getSessionToken(request);
  if (token === undefined) {
    throw unauthorizedError('UNAUTHENTICATED', '请先登录');
  }
  const resolved = resolveSession(ctx, token);
  return {
    account: resolved.account,
    expiresAt: resolved.expiresAt,
    tokenHash: resolved.tokenHash,
    token,
  };
}
