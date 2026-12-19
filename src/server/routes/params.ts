import { validationError } from '../errors';
import { assertId } from '../services/validation';

export function asObjectBody(body: unknown): Record<string, unknown> {
  if (typeof body === 'object' && body !== null && !Array.isArray(body)) {
    return body as Record<string, unknown>;
  }
  return {};
}

export function parseIdParam(field: string, value: unknown, label: string): number {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw validationError(field, `${label}不合法`);
  }
  return assertId(field, Number(value), label);
}

export function parseOptionalStringQuery(field: string, value: unknown): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw validationError(field, '请求参数不合法');
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

export function parseOptionalIntegerQuery(
  field: string,
  value: unknown,
  label: string,
): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string' || !/^-?\d+$/.test(value.trim())) {
    throw validationError(field, `${label}不合法`);
  }
  return Number(value.trim());
}

export function parseOptionalBooleanQuery(
  field: string,
  value: unknown,
  label: string,
): boolean | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === 'true' || value === '1') {
    return true;
  }
  if (value === 'false' || value === '0') {
    return false;
  }
  throw validationError(field, `${label}格式不正确`);
}
