import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;
const MAX_MEM = 64 * 1024 * 1024;
const MAX_SCRYPT_N = 1 << 20;

interface ScryptParams {
  N: number;
  r: number;
  p: number;
}

function deriveKey(password: string, salt: Buffer, params: ScryptParams): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(
      password,
      salt,
      KEY_LENGTH,
      { N: params.N, r: params.r, p: params.p, maxmem: MAX_MEM },
      (error, derivedKey) => {
        if (error) {
          reject(error);
        } else {
          resolve(derivedKey);
        }
      },
    );
  });
}

/** 使用 Node 标准库 scrypt 加盐哈希密码，格式：scrypt$N$r$p$salt$hash */
export async function hashPassword(password: string): Promise<string> {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('密码不能为空');
  }
  const salt = randomBytes(SALT_LENGTH);
  const derivedKey = await deriveKey(password, salt, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return [
    'scrypt',
    String(SCRYPT_N),
    String(SCRYPT_R),
    String(SCRYPT_P),
    salt.toString('base64url'),
    derivedKey.toString('base64url'),
  ].join('$');
}

function parseStoredHash(stored: string): {
  params: ScryptParams;
  salt: Buffer;
  hash: Buffer;
} | null {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return null;
  }
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (
    !Number.isInteger(N) ||
    !Number.isInteger(r) ||
    !Number.isInteger(p) ||
    N <= 1 ||
    N > MAX_SCRYPT_N ||
    r <= 0 ||
    p <= 0
  ) {
    return null;
  }
  const saltText = parts[4] ?? '';
  const hashText = parts[5] ?? '';
  if (saltText === '' || hashText === '') {
    return null;
  }
  try {
    const salt = Buffer.from(saltText, 'base64url');
    const hash = Buffer.from(hashText, 'base64url');
    if (salt.length === 0 || hash.length !== KEY_LENGTH) {
      return null;
    }
    return { params: { N, r, p }, salt, hash };
  } catch {
    return null;
  }
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (typeof password !== 'string' || password.length === 0 || typeof storedHash !== 'string') {
    return false;
  }
  const parsed = parseStoredHash(storedHash);
  if (parsed === null) {
    return false;
  }
  try {
    const derivedKey = await deriveKey(password, parsed.salt, parsed.params);
    if (derivedKey.length !== parsed.hash.length) {
      return false;
    }
    return timingSafeEqual(derivedKey, parsed.hash);
  } catch {
    return false;
  }
}
