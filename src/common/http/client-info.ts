import type { Request } from 'express';

export type RequestVia = 'direct' | 'cloudfront';

export interface ClientInfo {
  ip: string;
  via: RequestVia;
}

/** CloudFront 원본 사용자 지정 헤더. 값은 CloudFront 배포와 서버 .env에만 있다. */
export const ORIGIN_VERIFY_HEADER = 'x-origin-verify';

/*
 * 전달 헤더(X-Forwarded-For, CloudFront-Viewer-Address)는 누구나 붙일 수 있으므로
 * 원본 헤더의 비밀 값이 맞을 때만 믿는다. 그 밖에는 소켓 주소를 쓴다.
 */
export function getClientInfo(
  req: Request,
  originSecret: string | undefined,
): ClientInfo {
  const socketIp = req.socket?.remoteAddress ?? 'unknown';
  const verify = req.headers[ORIGIN_VERIFY_HEADER];
  if (!originSecret || verify !== originSecret) {
    return { ip: socketIp, via: 'direct' };
  }

  const viewer = req.headers['cloudfront-viewer-address'];
  if (typeof viewer === 'string' && viewer.length > 0) {
    // "1.2.3.4:5678" 또는 "2001:db8::1:5678" — 마지막 콜론 뒤는 포트
    const idx = viewer.lastIndexOf(':');
    return { ip: idx > 0 ? viewer.slice(0, idx) : viewer, via: 'cloudfront' };
  }
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return { ip: forwarded.split(',')[0].trim(), via: 'cloudfront' };
  }
  return { ip: socketIp, via: 'cloudfront' };
}
