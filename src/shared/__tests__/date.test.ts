import { describe, expect, it } from 'vitest';
import {
  addDays,
  createFixedClock,
  diffDays,
  formatDateInTimeZone,
  isValidDateOnly,
  todayInTimeZone,
} from '../date';

describe('date 日期与时钟工具', () => {
  it('按 Asia/Shanghai 计算自然日', () => {
    expect(todayInTimeZone(new Date('2025-12-31T15:59:59.000Z'))).toBe('2025-12-31');
    expect(todayInTimeZone(new Date('2025-12-31T16:00:00.000Z'))).toBe('2026-01-01');
    expect(formatDateInTimeZone(new Date('2026-12-18T02:00:00.000Z'))).toBe('2026-12-18');
  });

  it('固定时钟可冻结当前时间与今天', () => {
    const clock = createFixedClock('2025-12-31T16:30:00.000Z');
    expect(clock.now().toISOString()).toBe('2025-12-31T16:30:00.000Z');
    expect(clock.today()).toBe('2026-01-01');
    expect(() => createFixedClock('not-a-date')).toThrow();
  });

  it('日期合法性校验', () => {
    expect(isValidDateOnly('2026-12-18')).toBe(true);
    expect(isValidDateOnly('2024-02-29')).toBe(true);
    expect(isValidDateOnly('2026-02-29')).toBe(false);
    expect(isValidDateOnly('2026-13-01')).toBe(false);
    expect(isValidDateOnly('2026-1-1')).toBe(false);
  });

  it('日期加减天数跨月、跨年、闰年', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2025-02-28', 1)).toBe('2025-03-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-12-18', 0)).toBe('2026-12-18');
    expect(() => addDays('2026-02-30', 1)).toThrow();
    expect(() => addDays('2026-12-18', 1.5)).toThrow();
  });

  it('计算两个日期的自然日差', () => {
    expect(diffDays('2026-12-01', '2026-12-18')).toBe(17);
    expect(diffDays('2026-12-18', '2026-12-01')).toBe(-17);
    expect(diffDays('2026-12-18', '2026-12-18')).toBe(0);
    expect(() => diffDays('2026-12-18', '2026-02-30')).toThrow();
  });
});
