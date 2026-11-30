import { createHmac, timingSafeEqual } from 'crypto';

export interface AdminTokenPayload {
  sub: string;
  iat: number;
  exp: number;
}

function base64url(input: string): string {
  return Buffer.from(input).toString('base64url');
}

function signature(data: string, secret: string): string {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

/** HS256 JWT. 관리자 계정이 하나뿐이라 외부 라이브러리 없이 최소 기능만 둔다. */
export function signAdminToken(
  subject: string,
  secret: string,
  ttlSeconds: number,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): string {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload: AdminTokenPayload = {
    sub: subject,
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
  };
  const body = base64url(JSON.stringify(payload));
  return `${header}.${body}.${signature(`${header}.${body}`, secret)}`;
}

/** 서명·형식·만료가 맞으면 payload, 아니면 null. */
export function verifyAdminToken(
  token: string,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): AdminTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;

  const expected = Buffer.from(signature(`${header}.${body}`, secret));
  const actual = Buffer.from(sig);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null;
  }

  try {
    const decodedHeader = JSON.parse(
      Buffer.from(header, 'base64url').toString('utf8'),
    ) as { alg?: unknown };
    if (decodedHeader.alg !== 'HS256') return null;
    const payload = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as Partial<AdminTokenPayload>;
    if (
      typeof payload.sub !== 'string' ||
      typeof payload.iat !== 'number' ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSeconds
    ) {
      return null;
    }
    return { sub: payload.sub, iat: payload.iat, exp: payload.exp };
  } catch {
    return null;
  }
}
