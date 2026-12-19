import type { Migration } from '../migrator';
import { initialSchemaMigration } from './001_initial_schema';
import { authSessionsMigration } from './002_auth_sessions';
import { materialsMigration } from './003_materials';

export const migrations: readonly Migration[] = [
  initialSchemaMigration,
  authSessionsMigration,
  materialsMigration,
];
