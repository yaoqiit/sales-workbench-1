export const APP_TIME_ZONE = 'Asia/Shanghai';

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

interface DateParts {
  year: number;
  month: number;
  day: number;
}

function parseDateOnly(value: string): DateParts {
  const match = DATE_ONLY_PATTERN.exec(value);
  if (!match) {
    throw new Error(`日期格式不正确（应为 YYYY-MM-DD）: ${value}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`日期不存在: ${value}`);
  }
  return { year, month, day };
}

function formatDateParts(parts: DateParts): string {
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

function dateOnlyToUtcMs(value: string): number {
  const parts = parseDateOnly(value);
  return Date.UTC(parts.year, parts.month - 1, parts.day);
}

function utcMsToDateOnly(utcMs: number): string {
  const date = new Date(utcMs);
  return formatDateParts({
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  });
}

export function formatDateInTimeZone(date: Date, timeZone: string = APP_TIME_ZONE): string {
  if (Number.isNaN(date.getTime())) {
    throw new Error('无效的时间');
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  let year = '';
  let month = '';
  let day = '';
  for (const part of parts) {
    if (part.type === 'year') year = part.value;
    else if (part.type === 'month') month = part.value;
    else if (part.type === 'day') day = part.value;
  }
  if (year === '' || month === '' || day === '') {
    throw new Error('无法解析时区日期');
  }
  return `${year.padStart(4, '0')}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

export function todayInTimeZone(date: Date = new Date(), timeZone: string = APP_TIME_ZONE): string {
  return formatDateInTimeZone(date, timeZone);
}

export function isValidDateOnly(value: string): boolean {
  try {
    parseDateOnly(value);
    return true;
  } catch {
    return false;
  }
}

export function addDays(dateOnly: string, days: number): string {
  if (!Number.isInteger(days)) {
    throw new Error('天数必须是整数');
  }
  return utcMsToDateOnly(dateOnlyToUtcMs(dateOnly) + days * MS_PER_DAY);
}

export function diffDays(fromDate: string, toDate: string): number {
  return (dateOnlyToUtcMs(toDate) - dateOnlyToUtcMs(fromDate)) / MS_PER_DAY;
}

export interface Clock {
  now(): Date;
  today(): string;
}

export function createSystemClock(timeZone: string = APP_TIME_ZONE): Clock {
  return {
    now: () => new Date(),
    today: () => todayInTimeZone(new Date(), timeZone),
  };
}

export function createFixedClock(isoTimestamp: string, timeZone: string = APP_TIME_ZONE): Clock {
  const instant = new Date(isoTimestamp);
  if (Number.isNaN(instant.getTime())) {
    throw new Error(`无效的时间: ${isoTimestamp}`);
  }
  return {
    now: () => new Date(instant.getTime()),
    today: () => formatDateInTimeZone(instant, timeZone),
  };
}
