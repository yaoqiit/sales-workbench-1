import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppError } from '../../errors';
import {
  changePassword,
  createAccountWithPassword,
  hashSessionToken,
  login,
  logout,
  resolveSession,
  SESSION_TTL_MS,
} from '../auth';
import { captureAppError, closeTestEnv, createTestEnv, type TestEnv } from './helpers';

let env: TestEnv;

beforeEach(() => {
  env = createTestEnv();
});

afterEach(() => {
  closeTestEnv(env);
});

async function expectAuthError(promise: Promise<unknown>, code: string): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) {
      expect(error.code).toBe(code);
      return error;
    }
    throw error;
  }
  throw new Error(`期望抛出 AppError(${code})，但未抛出`);
}

function getStoredHash(accountId: number): string {
  const row = env.db
    .prepare('SELECT password_hash FROM accounts WHERE id = ?')
    .get(accountId) as unknown as { password_hash: string };
  return row.password_hash;
}

describe('账号密码与会话服务', () => {
  it('创建账号时密码使用加盐哈希存储，不保存明文', async () => {
    const password = 'StrongPass123';
    const account = await createAccountWithPassword(env, { username: 'alice', password });
    expect(account.username).toBe('alice');
    expect(JSON.stringify(account)).not.toContain(password);
    const stored = getStoredHash(account.id);
    expect(stored).toMatch(/^scrypt\$/);
    expect(stored).not.toContain(password);

    await expectAuthError(
      createAccountWithPassword(env, { username: 'alice', password: 'AnotherPass123' }),
      'USERNAME_TAKEN',
    );
    await expectAuthError(
      createAccountWithPassword(env, { username: 'bob', password: 'short' }),
      'VALIDATION_ERROR',
    );
  });

  it('正确密码登录成功并生成只存哈希的服务端会话，错误凭据返回统一提示', async () => {
    const account = await createAccountWithPassword(env, {
      username: 'alice',
      password: 'StrongPass123',
    });
    const result = await login(env, { username: 'alice', password: 'StrongPass123' });
    expect(result.account).toEqual(account);
    expect(result.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(result.expiresAt).toBe(
      new Date(Date.parse('2026-12-18T02:00:00.000Z') + SESSION_TTL_MS).toISOString(),
    );

    const sessionRow = env.db
      .prepare('SELECT token_hash, account_id FROM sessions WHERE account_id = ?')
      .get(account.id) as unknown as { token_hash: string; account_id: number };
    expect(Number(sessionRow.account_id)).toBe(account.id);
    expect(sessionRow.token_hash).toBe(hashSessionToken(result.token));
    expect(sessionRow.token_hash).not.toBe(result.token);
    expect(sessionRow.token_hash).toHaveLength(64);

    const resolved = resolveSession(env, result.token);
    expect(resolved.account).toEqual(account);
    expect(resolved.tokenHash).toBe(sessionRow.token_hash);

    const wrongPassword = await expectAuthError(
      login(env, { username: 'alice', password: 'WrongPass123' }),
      'INVALID_CREDENTIALS',
    );
    const unknownUser = await expectAuthError(
      login(env, { username: 'nobody', password: 'StrongPass123' }),
      'INVALID_CREDENTIALS',
    );
    expect(wrongPassword.message).toBe('用户名或密码错误');
    expect(unknownUser.message).toBe(wrongPassword.message);
  });

  it('登录参数缺失或格式错误返回校验错误', async () => {
    await expectAuthError(
      login(env, { username: '', password: 'StrongPass123' }),
      'VALIDATION_ERROR',
    );
    await expectAuthError(login(env, { username: 'alice', password: '' }), 'VALIDATION_ERROR');
    await expectAuthError(
      login(env, { username: 'alice', password: 12345678 }),
      'VALIDATION_ERROR',
    );
  });

  it('退出登录删除会话并使令牌立即失效', async () => {
    await createAccountWithPassword(env, { username: 'alice', password: 'StrongPass123' });
    const first = await login(env, { username: 'alice', password: 'StrongPass123' });
    const second = await login(env, { username: 'alice', password: 'StrongPass123' });

    logout(env, first.token);
    expect(() => resolveSession(env, first.token)).toThrow(AppError);
    expect(captureAppError(() => resolveSession(env, first.token)).code).toBe('UNAUTHENTICATED');
    expect(resolveSession(env, second.token).account.username).toBe('alice');
    logout(env, undefined);
    logout(env, 'not-a-real-token');
  });

  it('会话超过有效期后判定为过期并删除记录', async () => {
    await createAccountWithPassword(env, { username: 'alice', password: 'StrongPass123' });
    const result = await login(env, { username: 'alice', password: 'StrongPass123' });
    env.setNow(new Date(Date.parse(result.expiresAt) - 1000).toISOString());
    expect(resolveSession(env, result.token).account.username).toBe('alice');

    env.setNow(new Date(Date.parse(result.expiresAt) + 1000).toISOString());
    const expired = captureAppError(() => resolveSession(env, result.token));
    expect(expired.code).toBe('SESSION_EXPIRED');
    expect(expired.message).toBe('登录已过期，请重新登录');
    const remaining = env.db
      .prepare('SELECT COUNT(*) AS total FROM sessions WHERE token_hash = ?')
      .get(hashSessionToken(result.token)) as unknown as { total: number };
    expect(Number(remaining.total)).toBe(0);
  });

  it('修改密码校验原密码、新密码规则，并使其他会话失效', async () => {
    const account = await createAccountWithPassword(env, {
      username: 'alice',
      password: 'StrongPass123',
    });
    const first = await login(env, { username: 'alice', password: 'StrongPass123' });
    const second = await login(env, { username: 'alice', password: 'StrongPass123' });
    const currentHash = hashSessionToken(first.token);

    const wrongOld = await expectAuthError(
      changePassword(env, account.id, currentHash, {
        oldPassword: 'WrongPass123',
        newPassword: 'NewStrongPass456',
      }),
      'INVALID_OLD_PASSWORD',
    );
    expect(wrongOld.message).toBe('原密码不正确');

    await expectAuthError(
      changePassword(env, account.id, currentHash, {
        oldPassword: 'StrongPass123',
        newPassword: 'short',
      }),
      'VALIDATION_ERROR',
    );
    await expectAuthError(
      changePassword(env, account.id, currentHash, {
        oldPassword: 'StrongPass123',
        newPassword: 'StrongPass123',
      }),
      'VALIDATION_ERROR',
    );

    await changePassword(env, account.id, currentHash, {
      oldPassword: 'StrongPass123',
      newPassword: 'NewStrongPass456',
    });

    expect(resolveSession(env, first.token).account.id).toBe(account.id);
    const invalidated = captureAppError(() => resolveSession(env, second.token));
    expect(invalidated.code).toBe('UNAUTHENTICATED');
    await expectAuthError(
      login(env, { username: 'alice', password: 'StrongPass123' }),
      'INVALID_CREDENTIALS',
    );
    const relogin = await login(env, { username: 'alice', password: 'NewStrongPass456' });
    expect(relogin.account.username).toBe('alice');

    const stored = getStoredHash(account.id);
    expect(stored).toMatch(/^scrypt\$/);
    expect(stored).not.toContain('NewStrongPass456');
  });
});
