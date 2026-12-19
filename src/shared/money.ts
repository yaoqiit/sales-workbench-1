export const MAX_AMOUNT_CENTS = 9_999_999_999;

const AMOUNT_PATTERN = /^(\d+)(?:\.(\d{1,2}))?$/;

export function parseYuanToCents(input: string): number {
  const trimmed = input.trim();
  const match = AMOUNT_PATTERN.exec(trimmed);
  const yuanPart = match?.[1];
  if (!match || yuanPart === undefined) {
    throw new Error('金额格式不正确：请输入非负数字，最多两位小数');
  }
  const fenPart = (match[2] ?? '').padEnd(2, '0');
  const total = BigInt(yuanPart) * 100n + BigInt(fenPart);
  if (total > BigInt(MAX_AMOUNT_CENTS)) {
    throw new RangeError('金额超出允许范围');
  }
  return Number(total);
}

export function formatCents(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new RangeError('金额分值必须是非负安全整数');
  }
  const yuan = Math.floor(cents / 100);
  const fen = cents % 100;
  const yuanText = String(yuan).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${yuanText}.${String(fen).padStart(2, '0')}`;
}

/** 金额输入框回填值：不带千分位、固定两位小数（如 1500000 分 → "15000.00"） */
export function formatCentsInput(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new RangeError('金额分值必须是非负安全整数');
  }
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

export function sumCents(amounts: readonly number[]): number {
  let total = 0;
  for (const amount of amounts) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new RangeError('金额分值必须是非负安全整数');
    }
    total += amount;
    if (!Number.isSafeInteger(total)) {
      throw new RangeError('金额合计超出安全整数范围');
    }
  }
  return total;
}
