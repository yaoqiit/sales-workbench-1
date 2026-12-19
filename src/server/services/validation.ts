import { formatDateInTimeZone, isValidDateOnly } from '../../shared/date';
import { MAX_AMOUNT_CENTS } from '../../shared/money';
import { validationError } from '../errors';

const MOBILE_PATTERN = /^1[3-9]\d{9}$/;
const ISO_TIMESTAMP_PATTERN =
  /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/;

export function assertId(field: string, value: unknown, label = 'ID'): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw validationError(field, `${label}不合法`);
  }
  return value;
}

export function validateRequiredText(
  field: string,
  value: unknown,
  maxLength: number,
  label: string,
): string {
  if (typeof value !== 'string') {
    throw validationError(field, `${label}不能为空`);
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    throw validationError(field, `${label}不能为空`);
  }
  if (trimmed.length > maxLength) {
    throw validationError(field, `${label}不能超过 ${maxLength} 个字符`);
  }
  return trimmed;
}

export function validateOptionalText(
  field: string,
  value: unknown,
  maxLength: number,
  label: string,
): string {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value !== 'string') {
    throw validationError(field, `${label}格式不正确`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw validationError(field, `${label}不能超过 ${maxLength} 个字符`);
  }
  return trimmed;
}

export function validateFreeText(
  field: string,
  value: unknown,
  maxLength: number,
  label: string,
): string {
  if (typeof value !== 'string') {
    throw validationError(field, `${label}格式不正确`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw validationError(field, `${label}不能超过 ${maxLength} 个字符`);
  }
  return trimmed;
}

export function validateEnum<T extends string>(
  field: string,
  value: unknown,
  allowed: readonly T[],
  label: string,
): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw validationError(field, `${label}取值不合法`);
  }
  return value as T;
}

export function validateDateOnly(field: string, value: unknown, label: string): string {
  if (typeof value !== 'string' || !isValidDateOnly(value)) {
    throw validationError(field, `${label}格式不正确（应为 YYYY-MM-DD）`);
  }
  return value;
}

export function validateOptionalDateOnly(
  field: string,
  value: unknown,
  label: string,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw validationError(field, `${label}格式不正确（应为 YYYY-MM-DD）`);
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }
  return validateDateOnly(field, trimmed, label);
}

export function validateNotAfterToday(
  field: string,
  dateOnly: string,
  today: string,
  label: string,
): void {
  if (dateOnly > today) {
    throw validationError(field, `${label}不得晚于今天`);
  }
}

export function validateCents(field: string, value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw validationError(field, `${label}格式不正确`);
  }
  if (value <= 0) {
    throw validationError(field, `${label}必须大于 0`);
  }
  if (!Number.isSafeInteger(value)) {
    throw validationError(field, `${label}最多保留两位小数`);
  }
  if (value > MAX_AMOUNT_CENTS) {
    throw validationError(field, `${label}不能超过 99,999,999.99 元`);
  }
  return value;
}

export function validateOptionalPhone(field: string, value: unknown, label: string): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw validationError(field, `${label}格式不正确`);
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }
  if (!MOBILE_PATTERN.test(trimmed)) {
    throw validationError(field, `${label}格式不正确`);
  }
  return trimmed;
}

export function validateTimestampNotAfterNow(
  field: string,
  value: unknown,
  now: Date,
  label: string,
): string {
  if (typeof value !== 'string') {
    throw validationError(field, `${label}格式不正确`);
  }
  const trimmed = value.trim();
  const match = ISO_TIMESTAMP_PATTERN.exec(trimmed);
  if (!match) {
    throw validationError(field, `${label}格式不正确（需为带时区的 ISO 8601 时间）`);
  }
  const datePart = match[1] ?? '';
  const hour = Number(match[2]);
  const minute = Number(match[3]);
  const second = match[4] === undefined ? 0 : Number(match[4]);
  if (!isValidDateOnly(datePart) || hour > 23 || minute > 59 || second > 59) {
    throw validationError(field, `${label}不存在或格式不正确`);
  }
  const zone = match[6] ?? 'Z';
  if (zone !== 'Z') {
    const zoneMatch = /^[+-](\d{2}):(\d{2})$/.exec(zone);
    if (!zoneMatch || Number(zoneMatch[1]) > 23 || Number(zoneMatch[2]) > 59) {
      throw validationError(field, `${label}时区偏移不合法`);
    }
  }
  const ms = new Date(trimmed).getTime();
  if (Number.isNaN(ms)) {
    throw validationError(field, `${label}格式不正确`);
  }
  if (ms > now.getTime()) {
    throw validationError(field, `${label}不得晚于当前时间`);
  }
  return new Date(ms).toISOString();
}

export function shanghaiDateOfIso(isoTimestamp: string): string {
  return formatDateInTimeZone(new Date(isoTimestamp));
}

export function validateTagIds(value: unknown): number[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw validationError('tagIds', '标签列表格式不正确');
  }
  const ids: number[] = [];
  for (const item of value) {
    const id = assertId('tagIds', item, '标签 ID');
    if (!ids.includes(id)) {
      ids.push(id);
    }
  }
  return ids;
}
