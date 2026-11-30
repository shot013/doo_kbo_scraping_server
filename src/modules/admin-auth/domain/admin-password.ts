import { randomBytes, scryptSync, timingSafeEqual } from 'crypto';

const KEY_LENGTH = 64;

/** `scrypt:<salt hex>:<hash hex>` 형식. .env의 ADMIN_PASSWORD_HASH에 넣는다 (docker compose env_file이 `$`를 변수로 해석하므로 쓰지 않는다). */
export function hashAdminPassword(
  password: string,
  salt: string = randomBytes(16).toString('hex'),
): string {
  const hash = scryptSync(password, salt, KEY_LENGTH).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyAdminPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split(':');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  if (expected.length !== KEY_LENGTH) return false;
  const actual = scryptSync(password, salt, KEY_LENGTH);
  return timingSafeEqual(expected, actual);
}
