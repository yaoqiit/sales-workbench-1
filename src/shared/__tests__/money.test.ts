import { describe, expect, it } from 'vitest';
import { formatCents, MAX_AMOUNT_CENTS, parseYuanToCents, sumCents } from '../money';

describe('money 金额工具', () => {
  it('将合法金额字符串精确转换为整数分', () => {
    expect(parseYuanToCents('0')).toBe(0);
    expect(parseYuanToCents('0.5')).toBe(50);
    expect(parseYuanToCents('12')).toBe(1200);
    expect(parseYuanToCents('12.3')).toBe(1230);
    expect(parseYuanToCents('1234.56')).toBe(123456);
    expect(parseYuanToCents(' 12.34 ')).toBe(1234);
    expect(parseYuanToCents('99999999.99')).toBe(MAX_AMOUNT_CENTS);
  });

  it('拒绝非法格式及超范围金额', () => {
    expect(() => parseYuanToCents('')).toThrow();
    expect(() => parseYuanToCents('abc')).toThrow();
    expect(() => parseYuanToCents('-1')).toThrow();
    expect(() => parseYuanToCents('1.234')).toThrow();
    expect(() => parseYuanToCents('1,000.00')).toThrow();
    expect(() => parseYuanToCents('12.')).toThrow();
    expect(() => parseYuanToCents('.5')).toThrow();
    expect(() => parseYuanToCents('100000000.00')).toThrow(RangeError);
  });

  it('格式化整数分为两位小数且带千分位', () => {
    expect(formatCents(0)).toBe('0.00');
    expect(formatCents(5)).toBe('0.05');
    expect(formatCents(100)).toBe('1.00');
    expect(formatCents(123456789)).toBe('1,234,567.89');
    expect(formatCents(MAX_AMOUNT_CENTS)).toBe('99,999,999.99');
  });

  it('格式化拒绝非法分值', () => {
    expect(() => formatCents(-1)).toThrow(RangeError);
    expect(() => formatCents(1.5)).toThrow(RangeError);
    expect(() => formatCents(Number.NaN)).toThrow(RangeError);
  });

  it('汇总整数分', () => {
    expect(sumCents([])).toBe(0);
    expect(sumCents([100, 200, 5])).toBe(305);
    expect(() => sumCents([100, -1])).toThrow(RangeError);
  });
});
