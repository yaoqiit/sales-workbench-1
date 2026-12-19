import { DatabaseSync } from 'node:sqlite';
import { todayInTimeZone, type Clock } from '../../../shared/date';
import { openDatabase } from '../../db/connection';
import { migrations } from '../../db/migrations';
import { runMigrations } from '../../db/migrator';
import { AppError } from '../../errors';
import { createAccount } from '../accounts';
import type { ServiceContext } from '../context';

export const TEST_NOW = '2026-12-18T02:00:00.000Z';

export interface TestEnv extends ServiceContext {
  accountId: number;
  setNow(isoTimestamp: string): void;
  createAccount(username: string): number;
}

export function createTestEnv(initialIso: string = TEST_NOW): TestEnv {
  const db: DatabaseSync = openDatabase(':memory:');
  runMigrations(db, migrations);
  let currentMs = new Date(initialIso).getTime();
  if (Number.isNaN(currentMs)) {
    throw new Error(`无效时间: ${initialIso}`);
  }
  const clock: Clock = {
    now: () => new Date(currentMs),
    today: () => todayInTimeZone(new Date(currentMs)),
  };
  const base: ServiceContext = { db, clock };
  const account = createAccount(base, { username: 'tester', passwordHash: 'hash-placeholder' });
  return {
    db,
    clock,
    accountId: account.id,
    setNow(isoTimestamp: string) {
      const ms = new Date(isoTimestamp).getTime();
      if (Number.isNaN(ms)) {
        throw new Error(`无效时间: ${isoTimestamp}`);
      }
      currentMs = ms;
    },
    createAccount(username: string) {
      return createAccount(base, { username, passwordHash: 'hash-placeholder' }).id;
    },
  };
}

export function closeTestEnv(env: TestEnv): void {
  env.db.close();
}

export function captureAppError(fn: () => unknown): AppError {
  try {
    fn();
  } catch (error) {
    if (error instanceof AppError) {
      return error;
    }
    throw error;
  }
  throw new Error('期望抛出 AppError，但未抛出');
}
