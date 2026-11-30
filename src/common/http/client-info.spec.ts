import type { Request } from 'express';
import { getClientInfo } from './client-info';

function req(headers: Record<string, string>): Request {
  return {
    headers,
    socket: { remoteAddress: '10.0.0.1' },
  } as unknown as Request;
}

describe('getClientInfo', () => {
  it('treats requests without the origin secret as direct', () => {
    expect(
      getClientInfo(req({ 'x-forwarded-for': '6.6.6.6' }), 'secret'),
    ).toEqual({ ip: '10.0.0.1', via: 'direct' });
  });

  it('ignores a forged origin header', () => {
    expect(
      getClientInfo(
        req({ 'x-origin-verify': 'guess', 'x-forwarded-for': '6.6.6.6' }),
        'secret',
      ),
    ).toEqual({ ip: '10.0.0.1', via: 'direct' });
  });

  it('is always direct when no secret is configured', () => {
    expect(getClientInfo(req({ 'x-origin-verify': '' }), undefined).via).toBe(
      'direct',
    );
  });

  it('reads the viewer address through CloudFront', () => {
    expect(
      getClientInfo(
        req({
          'x-origin-verify': 'secret',
          'cloudfront-viewer-address': '1.2.3.4:5678',
        }),
        'secret',
      ),
    ).toEqual({ ip: '1.2.3.4', via: 'cloudfront' });
    expect(
      getClientInfo(
        req({
          'x-origin-verify': 'secret',
          'x-forwarded-for': '5.5.5.5, 7.7.7.7',
        }),
        'secret',
      ),
    ).toEqual({ ip: '5.5.5.5', via: 'cloudfront' });
  });
});
