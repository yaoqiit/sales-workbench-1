import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../password';

describe('密码哈希（scrypt）', () => {
  it('哈希结果不包含明文且使用随机盐', async () => {
    const password = 'StrongPass123';
    const first = await hashPassword(password);
    const second = await hashPassword(password);
    expect(first).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(first).not.toContain(password);
    expect(second).not.toContain(password);
    expect(first).not.toBe(second);
  });

  it('正确密码校验通过，错误密码与篡改哈希校验失败', async () => {
    const stored = await hashPassword('StrongPass123');
    await expect(verifyPassword('StrongPass123', stored)).resolves.toBe(true);
    await expect(verifyPassword('StrongPass124', stored)).resolves.toBe(false);
    await expect(verifyPassword('', stored)).resolves.toBe(false);
    const tampered = `${stored.slice(0, -2)}AA`;
    await expect(verifyPassword('StrongPass123', tampered)).resolves.toBe(false);
  });

  it('格式不合法的哈希不会抛错且校验失败', async () => {
    await expect(verifyPassword('anything', 'plain-text')).resolves.toBe(false);
    await expect(verifyPassword('anything', 'scrypt$bad$8$1$salt$hash')).resolves.toBe(false);
    await expect(verifyPassword('anything', 'scrypt$16384$8$1$$')).resolves.toBe(false);
    await expect(verifyPassword('anything', '')).resolves.toBe(false);
  });
});
