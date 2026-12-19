import type { DatabaseSync } from 'node:sqlite';
import type { Clock } from '../../shared/date';

export interface ServiceContext {
  db: DatabaseSync;
  clock: Clock;
}
