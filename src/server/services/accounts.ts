import type { Account } from '../../shared/domain';
import { businessRuleError, notFoundError, validationError } from '../errors';
import type { ServiceContext } from './context';
import { assertId, validateRequiredText } from './validation';

interface AccountRow {
  id: number;
  username: string;
  password_hash: string;
  created_at: string;
  updated_at: string;
}

export interface CreateAccountInput {
  username: string;
  passwordHash: string;
}

function mapAccount(row: AccountRow): Account {
  return {
    id: Number(row.id),
    username: row.username,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getAccountRow(ctx: ServiceContext, accountId: number): AccountRow | undefined {
  return ctx.db
    .prepare(
      'SELECT id, username, password_hash, created_at, updated_at FROM accounts WHERE id = ?',
    )
    .get(accountId) as unknown as AccountRow | undefined;
}

export function createAccount(ctx: ServiceContext, input: CreateAccountInput): Account {
  const username = validateRequiredText('username', input.username, 50, '用户名');
  if (typeof input.passwordHash !== 'string' || input.passwordHash.trim() === '') {
    throw validationError('passwordHash', '密码哈希不能为空');
  }
  const now = ctx.clock.now().toISOString();
  const existing = ctx.db
    .prepare('SELECT id FROM accounts WHERE username = ?')
    .get(username) as unknown as { id: number } | undefined;
  if (existing !== undefined) {
    throw businessRuleError('USERNAME_TAKEN', '用户名已存在');
  }
  try {
    const result = ctx.db
      .prepare(
        'INSERT INTO accounts (username, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?)',
      )
      .run(username, input.passwordHash, now, now);
    const row = getAccountRow(ctx, Number(result.lastInsertRowid));
    if (row === undefined) {
      throw new Error('账号创建失败');
    }
    return mapAccount(row);
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
      throw businessRuleError('USERNAME_TAKEN', '用户名已存在');
    }
    throw error;
  }
}

export function getAccountById(ctx: ServiceContext, accountId: number): Account {
  const id = assertId('accountId', accountId, '账号 ID');
  const row = getAccountRow(ctx, id);
  if (row === undefined) {
    throw notFoundError('账号不存在');
  }
  return mapAccount(row);
}
