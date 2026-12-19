import { createHash, randomBytes } from 'node:crypto';
import type { Account } from '../../shared/domain';
import { hashPassword, verifyPassword } from '../auth/password';
import { withTransaction } from '../db/transaction';
import { AppError, notFoundError, unauthorizedError, validationError } from '../errors';
import { createAccount } from './accounts';
import type { ServiceContext } from './context';
import { assertId, validateRequiredText } from './validation';

export const SESSION_COOKIE_NAME = 'sw_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

interface AccountAuthRow {
  id: number;
  username: string;
  password_hash: string;
  created_at: string;
  updated_at: string;
}

interface SessionAccountRow extends AccountAuthRow {
  token_hash: string;
  expires_at: string;
}

export interface LoginInput {
  username: unknown;
  password: unknown;
}

export interface ChangePasswordInput {
  oldPassword: unknown;
  newPassword: unknown;
}

export interface LoginResult {
  account: Account;
  token: string;
  expiresAt: string;
}

export interface ResolvedSession {
  account: Account;
  expiresAt: string;
  tokenHash: string;
}

function mapAccount(row: AccountAuthRow): Account {
  return {
    id: Number(row.id),
    username: row.username,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

let dummyHashPromise: Promise<string> | undefined;

function getDummyHash(): Promise<string> {
  dummyHashPromise ??= hashPassword('sales-workbench-dummy-password');
  return dummyHashPromise;
}

function validateNewPassword(field: string, value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw validationError(field, '密码不能为空');
  }
  if (value.trim().length === 0) {
    throw validationError(field, '密码不能全为空格');
  }
  if (value.length < PASSWORD_MIN_LENGTH) {
    throw validationError(field, `密码长度至少为 ${PASSWORD_MIN_LENGTH} 个字符`);
  }
  if (value.length > PASSWORD_MAX_LENGTH) {
    throw validationError(field, `密码长度不能超过 ${PASSWORD_MAX_LENGTH} 个字符`);
  }
  return value;
}

function validateExistingPassword(field: string, value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw validationError(field, `${label}不能为空`);
  }
  if (value.length > PASSWORD_MAX_LENGTH) {
    throw validationError(field, `${label}长度不能超过 ${PASSWORD_MAX_LENGTH} 个字符`);
  }
  return value;
}

export async function createAccountWithPassword(
  ctx: ServiceContext,
  input: LoginInput,
): Promise<Account> {
  const username = validateRequiredText('username', input.username, 50, '用户名');
  const password = validateNewPassword('password', input.password);
  const passwordHash = await hashPassword(password);
  return createAccount(ctx, { username, passwordHash });
}

function createSession(ctx: ServiceContext, accountId: number): { token: string; expiresAt: string } {
  const now = ctx.clock.now();
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
  const token = randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(token);

  withTransaction(ctx.db, () => {
    ctx.db
      .prepare('DELETE FROM sessions WHERE account_id = ? AND expires_at <= ?')
      .run(accountId, nowIso);
    ctx.db
      .prepare(
        'INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
      )
      .run(tokenHash, accountId, nowIso, expiresAt);
  });

  return { token, expiresAt };
}

export async function login(ctx: ServiceContext, input: LoginInput): Promise<LoginResult> {
  const username = validateRequiredText('username', input.username, 50, '用户名');
  const password = validateExistingPassword('password', input.password, '密码');
  const row = ctx.db
    .prepare(
      'SELECT id, username, password_hash, created_at, updated_at FROM accounts WHERE username = ?',
    )
    .get(username) as unknown as AccountAuthRow | undefined;
  const storedHash = row?.password_hash ?? (await getDummyHash());
  const passwordMatches = await verifyPassword(password, storedHash);
  if (row === undefined || !passwordMatches) {
    throw unauthorizedError('INVALID_CREDENTIALS', '用户名或密码错误');
  }

  const { token, expiresAt } = createSession(ctx, Number(row.id));
  return { account: mapAccount(row), token, expiresAt };
}

/** 取默认账号（第一个账号），免登录模式下使用 */
export function getDefaultAccount(ctx: ServiceContext): Account | undefined {
  const row = ctx.db
    .prepare('SELECT id, username, password_hash, created_at, updated_at FROM accounts ORDER BY id LIMIT 1')
    .get() as unknown as AccountAuthRow | undefined;
  return row === undefined ? undefined : mapAccount(row);
}

/** 免登录模式：直接为默认账号创建会话 */
export function autoLogin(ctx: ServiceContext): LoginResult | undefined {
  const account = getDefaultAccount(ctx);
  if (account === undefined) {
    return undefined;
  }
  const { token, expiresAt } = createSession(ctx, account.id);
  return { account, token, expiresAt };
}

export function resolveSession(ctx: ServiceContext, token: string | undefined): ResolvedSession {
  if (typeof token !== 'string' || token.trim() === '') {
    throw unauthorizedError('UNAUTHENTICATED', '请先登录');
  }
  const tokenHash = hashSessionToken(token);
  const row = ctx.db
    .prepare(
      `SELECT s.token_hash, s.expires_at,
              a.id, a.username, a.password_hash, a.created_at, a.updated_at
       FROM sessions s
       JOIN accounts a ON a.id = s.account_id
       WHERE s.token_hash = ?`,
    )
    .get(tokenHash) as unknown as SessionAccountRow | undefined;
  if (row === undefined) {
    throw unauthorizedError('UNAUTHENTICATED', '请先登录');
  }
  if (Date.parse(row.expires_at) <= ctx.clock.now().getTime()) {
    ctx.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    throw unauthorizedError('SESSION_EXPIRED', '登录已过期，请重新登录');
  }
  return {
    account: mapAccount(row),
    expiresAt: row.expires_at,
    tokenHash,
  };
}

export function logout(ctx: ServiceContext, token: string | undefined): void {
  if (typeof token !== 'string' || token.trim() === '') {
    return;
  }
  ctx.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashSessionToken(token));
}

export async function changePassword(
  ctx: ServiceContext,
  accountId: number,
  currentTokenHash: string,
  input: ChangePasswordInput,
): Promise<void> {
  const id = assertId('accountId', accountId, '账号 ID');
  const oldPassword = validateExistingPassword('oldPassword', input.oldPassword, '原密码');
  const newPassword = validateNewPassword('newPassword', input.newPassword);
  const row = ctx.db
    .prepare(
      'SELECT id, username, password_hash, created_at, updated_at FROM accounts WHERE id = ?',
    )
    .get(id) as unknown as AccountAuthRow | undefined;
  if (row === undefined) {
    throw notFoundError('账号不存在');
  }
  const oldMatches = await verifyPassword(oldPassword, row.password_hash);
  if (!oldMatches) {
    throw new AppError(400, 'INVALID_OLD_PASSWORD', '原密码不正确', { field: 'oldPassword' });
  }
  if (oldPassword === newPassword) {
    throw validationError('newPassword', '新密码不能与原密码相同');
  }
  const newHash = await hashPassword(newPassword);
  const nowIso = ctx.clock.now().toISOString();

  withTransaction(ctx.db, () => {
    ctx.db
      .prepare('UPDATE accounts SET password_hash = ?, updated_at = ? WHERE id = ?')
      .run(newHash, nowIso, id);
    ctx.db
      .prepare('DELETE FROM sessions WHERE account_id = ? AND token_hash <> ?')
      .run(id, currentTokenHash);
  });
}
