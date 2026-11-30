import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hashAdminPassword } from '../domain/admin-password';
import { AdminAuthGuard } from './admin-auth.guard';
import { AdminAuthService } from './admin-auth.service';

function makeService(env: Record<string, string>): AdminAuthService {
  return new AdminAuthService({
    get: (key: string) => env[key],
  } as unknown as ConfigService);
}

function contextWith(headers: Record<string, string>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as unknown as ExecutionContext;
}

describe('AdminAuthGuard', () => {
  const env = {
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD_HASH: hashAdminPassword('pw'),
    ADMIN_JWT_SECRET: 'secret',
    ADMIN_API_KEY: 'ops-key',
  };
  const service = makeService(env);
  const guard = new AdminAuthGuard(service);

  it('allows a token issued by login', () => {
    const { accessToken } = service.login('admin', 'pw', '1.1.1.1');
    expect(
      guard.canActivate(
        contextWith({ authorization: `Bearer ${accessToken}` }),
      ),
    ).toBe(true);
  });

  it('allows the ops key and rejects a wrong one', () => {
    expect(guard.canActivate(contextWith({ 'x-admin-key': 'ops-key' }))).toBe(
      true,
    );
    expect(() =>
      guard.canActivate(contextWith({ 'x-admin-key': 'nope' })),
    ).toThrow(UnauthorizedException);
  });

  it('rejects missing or invalid credentials', () => {
    expect(() => guard.canActivate(contextWith({}))).toThrow(
      UnauthorizedException,
    );
    expect(() =>
      guard.canActivate(contextWith({ authorization: 'Bearer abc.def.ghi' })),
    ).toThrow(UnauthorizedException);
  });

  it('rejects everything when the account is not configured', () => {
    const empty = makeService({});
    const emptyGuard = new AdminAuthGuard(empty);
    expect(() =>
      emptyGuard.canActivate(contextWith({ 'x-admin-key': '' })),
    ).toThrow(UnauthorizedException);
    expect(() => empty.login('admin', 'pw', 'ip')).toThrow(
      'admin account is not configured',
    );
  });
});

describe('AdminAuthService.login', () => {
  it('returns 429 after five failures from the same IP', () => {
    const service = makeService({
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD_HASH: hashAdminPassword('pw'),
      ADMIN_JWT_SECRET: 'secret',
    });
    for (let i = 0; i < 5; i++) {
      expect(() => service.login('admin', 'bad', '2.2.2.2')).toThrow(
        UnauthorizedException,
      );
    }
    expect(() => service.login('admin', 'pw', '2.2.2.2')).toThrow(
      /too many failed attempts/,
    );
    expect(service.login('admin', 'pw', '3.3.3.3').tokenType).toBe('Bearer');
  });
});
