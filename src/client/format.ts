import { APP_TIME_ZONE, formatDateInTimeZone } from '../shared/date';
import { formatCents } from '../shared/money';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** 将 ISO 时间戳格式化为 Asia/Shanghai 的 YYYY-MM-DD HH:mm */
export function formatDateTime(iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso === '') {
    return '—';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  const hour = pick('hour') === '24' ? '00' : pick('hour');
  return `${pick('year').padStart(4, '0')}-${pick('month')}-${pick('day')} ${pad(Number(hour))}:${pick('minute')}`;
}

export function formatDateOnly(value: string | null | undefined): string {
  return value === null || value === undefined || value === '' ? '—' : value;
}

/** 金额（分）格式化为千分位两位小数文本，支持负值；空值显示 — */
export function formatAmount(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) {
    return '—';
  }
  return cents < 0 ? `-${formatCents(-cents)}` : formatCents(cents);
}

/** 当前业务日期（Asia/Shanghai，YYYY-MM-DD） */
export function getTodayDateOnly(): string {
  return formatDateInTimeZone(new Date());
}

/** 将 ISO 时间戳转为 datetime-local 输入值（Asia/Shanghai，YYYY-MM-DDTHH:mm） */
export function formatDateTimeInput(iso: string | null | undefined): string {
  const formatted = formatDateTime(iso);
  if (formatted === '—') {
    return '';
  }
  return formatted.replace(' ', 'T');
}

/** 当前时间（Asia/Shanghai，精确到分钟）作为 datetime-local 输入值 */
export function getCurrentDateTimeInput(): string {
  return formatDateTimeInput(new Date().toISOString());
}

/** 将 Asia/Shanghai 的 datetime-local 输入值转为带时区的 ISO 时间戳 */
export function shanghaiDateTimeInputToIso(value: string): string {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}:00+08:00`;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}+08:00`;
  }
  return trimmed;
}

export function formatAllocationSummaryText(
  allocations: readonly { planDisplayName: string; amountCents: number }[],
  paymentStatus?: 'active' | 'voided',
): string {
  if (paymentStatus === 'voided') {
    return '已作废，不参与冲抵';
  }
  if (allocations.length === 0) {
    return '—';
  }
  return allocations
    .map((item) => `${item.planDisplayName} ${formatCents(item.amountCents)}`)
    .join('；');
}
