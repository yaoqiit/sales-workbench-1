import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import { createAccountWithPassword } from '../services/auth';
import type { TestEnv } from '../services/__tests__/helpers';
import { closeTestEnv, createTestEnv } from '../services/__tests__/helpers';

const PASSWORD = 'StrongPass123';
const NEW_PASSWORD = 'NewStrongPass456';

let env: TestEnv;
let app: FastifyInstance;

beforeEach(async () => {
  env = createTestEnv();
  app = await buildApp({ db: env.db, clock: env.clock, clientDistDir: null });
});

afterEach(async () => {
  await app.close();
  closeTestEnv(env);
});

function getSetCookieHeader(headers: Record<string, unknown>): string {
  const raw = headers['set-cookie'];
  if (Array.isArray(raw)) {
    return String(raw[0] ?? '');
  }
  return raw === undefined ? '' : String(raw);
}

function getSessionCookie(headers: Record<string, unknown>): string {
  const header = getSetCookieHeader(headers);
  return header.split(';')[0] ?? '';
}

async function loginRequest(username: string, password: string) {
  return app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password },
  });
}

describe('认证接口与未登录拦截', () => {
  it('未登录或无效会话访问受保护接口返回 401 统一结构', async () => {
    const noCookie = await app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(noCookie.statusCode).toBe(401);
    expect(noCookie.json()).toEqual({
      ok: false,
      error: { code: 'UNAUTHENTICATED', message: '请先登录' },
    });

    const invalid = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: 'sw_session=invalid-token' },
    });
    expect(invalid.statusCode).toBe(401);
    expect(invalid.json()).toEqual({
      ok: false,
      error: { code: 'UNAUTHENTICATED', message: '请先登录' },
    });

    const changePassword = await app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      payload: { oldPassword: PASSWORD, newPassword: NEW_PASSWORD },
    });
    expect(changePassword.statusCode).toBe(401);
    expect(changePassword.json()).toEqual({
      ok: false,
      error: { code: 'UNAUTHENTICATED', message: '请先登录' },
    });
  });

  it('登录成功写入 HttpOnly 会话 Cookie，响应不包含密码或哈希', async () => {
    const account = await createAccountWithPassword(env, { username: 'alice', password: PASSWORD });
    const response = await loginRequest('alice', PASSWORD);
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toEqual({
      ok: true,
      data: {
        account,
        expiresAt: new Date(env.clock.now().getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      },
    });
    expect(response.body).not.toContain(PASSWORD);
    expect(response.body).not.toContain('scrypt');
    expect(response.body).not.toContain('password');

    const cookieHeader = getSetCookieHeader(response.headers as Record<string, unknown>);
    expect(cookieHeader).toContain('sw_session=');
    expect(cookieHeader).toContain('HttpOnly');
    expect(cookieHeader).toContain('SameSite=Lax');
    expect(cookieHeader).toContain('Path=/');
    expect(cookieHeader).toContain('Max-Age=');
    expect(cookieHeader).not.toContain('Secure');

    const cookie = getSessionCookie(response.headers as Record<string, unknown>);
    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({
      ok: true,
      data: { account, expiresAt: body.data.expiresAt },
    });
    expect(me.body).not.toContain('scrypt');
    expect(me.headers['cache-control']).toBe('no-store');
  });

  it('错误凭据登录返回 401 与统一错误提示，不设置会话 Cookie', async () => {
    await createAccountWithPassword(env, { username: 'alice', password: PASSWORD });
    const wrong = await loginRequest('alice', 'WrongPass123');
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json()).toEqual({
      ok: false,
      error: { code: 'INVALID_CREDENTIALS', message: '用户名或密码错误' },
    });
    expect(wrong.headers['set-cookie']).toBeUndefined();
    expect(wrong.body).not.toContain('WrongPass123');

    const unknown = await loginRequest('nobody', PASSWORD);
    expect(unknown.statusCode).toBe(401);
    expect(unknown.json()).toEqual({
      ok: false,
      error: { code: 'INVALID_CREDENTIALS', message: '用户名或密码错误' },
    });
    expect(unknown.headers['set-cookie']).toBeUndefined();

    const missing = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice' },
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json()).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(missing.headers['set-cookie']).toBeUndefined();
  });

  it('退出登录清除 Cookie 并使旧会话立即失效', async () => {
    await createAccountWithPassword(env, { username: 'alice', password: PASSWORD });
    const loginResponse = await loginRequest('alice', PASSWORD);
    const cookie = getSessionCookie(loginResponse.headers as Record<string, unknown>);

    const logoutResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie },
    });
    expect(logoutResponse.statusCode).toBe(200);
    expect(logoutResponse.json()).toEqual({ ok: true, data: { loggedOut: true } });
    const cleared = getSetCookieHeader(logoutResponse.headers as Record<string, unknown>);
    expect(cleared).toContain('sw_session=');
    expect(cleared).toContain('Max-Age=0');
    expect(cleared).toContain('HttpOnly');

    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie },
    });
    expect(me.statusCode).toBe(401);
    expect(me.json()).toEqual({
      ok: false,
      error: { code: 'UNAUTHENTICATED', message: '请先登录' },
    });
  });

  it('修改密码需登录并校验原密码，成功后其他会话失效、新密码可登录', async () => {
    const account = await createAccountWithPassword(env, { username: 'alice', password: PASSWORD });
    const loginOne = await loginRequest('alice', PASSWORD);
    const loginTwo = await loginRequest('alice', PASSWORD);
    const cookieOne = getSessionCookie(loginOne.headers as Record<string, unknown>);
    const cookieTwo = getSessionCookie(loginTwo.headers as Record<string, unknown>);

    const wrongOld = await app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: { cookie: cookieOne },
      payload: { oldPassword: 'WrongPass123', newPassword: NEW_PASSWORD },
    });
    expect(wrongOld.statusCode).toBe(400);
    expect(wrongOld.json()).toEqual({
      ok: false,
      error: {
        code: 'INVALID_OLD_PASSWORD',
        message: '原密码不正确',
        details: { field: 'oldPassword' },
      },
    });
    expect(wrongOld.body).not.toContain('WrongPass123');

    const success = await app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: { cookie: cookieOne },
      payload: { oldPassword: PASSWORD, newPassword: NEW_PASSWORD },
    });
    expect(success.statusCode).toBe(200);
    expect(success.json()).toEqual({ ok: true, data: { changed: true } });
    expect(success.body).not.toContain(PASSWORD);
    expect(success.body).not.toContain(NEW_PASSWORD);

    const meOne = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: cookieOne },
    });
    expect(meOne.statusCode).toBe(200);
    expect(meOne.json().data.account.id).toBe(account.id);

    const meTwo = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: cookieTwo },
    });
    expect(meTwo.statusCode).toBe(401);
    expect(meTwo.json().error.code).toBe('UNAUTHENTICATED');

    const oldLogin = await loginRequest('alice', PASSWORD);
    expect(oldLogin.statusCode).toBe(401);
    const newLogin = await loginRequest('alice', NEW_PASSWORD);
    expect(newLogin.statusCode).toBe(200);
  });

  it('会话过期后访问受保护接口返回 SESSION_EXPIRED 并清理会话', async () => {
    await createAccountWithPassword(env, { username: 'alice', password: PASSWORD });
    const loginResponse = await loginRequest('alice', PASSWORD);
    const cookie = getSessionCookie(loginResponse.headers as Record<string, unknown>);
    const expiresAt = loginResponse.json().data.expiresAt as string;
    env.setNow(new Date(Date.parse(expiresAt) + 1000).toISOString());

    const expired = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie },
    });
    expect(expired.statusCode).toBe(401);
    expect(expired.json()).toEqual({
      ok: false,
      error: { code: 'SESSION_EXPIRED', message: '登录已过期，请重新登录' },
    });

    const afterCleanup = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie },
    });
    expect(afterCleanup.statusCode).toBe(401);
    expect(afterCleanup.json().error.code).toBe('UNAUTHENTICATED');
  });
});
