import { hashAdminPassword, verifyAdminPassword } from './admin-password';
import { signAdminToken, verifyAdminToken } from './admin-token';
import { LoginAttemptLimiter } from './login-attempt-limiter';

describe('admin token', () => {
  const now = 1_800_000_000;

  it('verifies a token it signed until it expires', () => {
    const token = signAdminToken('admin', 'secret', 60, now);
    expect(verifyAdminToken(token, 'secret', now + 59)?.sub).toBe('admin');
    expect(verifyAdminToken(token, 'secret', now + 60)).toBeNull();
  });

  it('rejects a token signed with another secret or tampered payload', () => {
    const token = signAdminToken('admin', 'secret', 60, now);
    expect(verifyAdminToken(token, 'other', now)).toBeNull();
    const [h, , s] = token.split('.');
    const forged = Buffer.from(
      JSON.stringify({ sub: 'admin', iat: now, exp: now + 99999 }),
    ).toString('base64url');
    expect(verifyAdminToken(`${h}.${forged}.${s}`, 'secret', now)).toBeNull();
    expect(verifyAdminToken('not-a-token', 'secret', now)).toBeNull();
  });
});

describe('admin password', () => {
  it('verifies only the original password', () => {
    const stored = hashAdminPassword('pa$$word');
    expect(stored.startsWith('scrypt:')).toBe(true);
    expect(verifyAdminPassword('pa$$word', stored)).toBe(true);
    expect(verifyAdminPassword('wrong', stored)).toBe(false);
    expect(verifyAdminPassword('pa$$word', 'plain-text')).toBe(false);
  });
});

describe('LoginAttemptLimiter', () => {
  const limiter = () =>
    new LoginAttemptLimiter({ maxFailures: 3, windowMs: 1000, lockMs: 5000 });

  it('locks after max failures within the window and unlocks later', () => {
    const l = limiter();
    l.recordFailure('ip', 0);
    l.recordFailure('ip', 100);
    expect(l.lockedFor('ip', 200)).toBe(0);
    l.recordFailure('ip', 200);
    expect(l.lockedFor('ip', 300)).toBe(4900);
    expect(l.lockedFor('ip', 5200)).toBe(0);
  });

  it('forgets failures outside the window and after success', () => {
    const l = limiter();
    l.recordFailure('ip', 0);
    l.recordFailure('ip', 100);
    l.recordFailure('ip', 1500);
    expect(l.lockedFor('ip', 1500)).toBe(0);
    l.recordSuccess('ip');
    l.recordFailure('ip', 1600);
    expect(l.lockedFor('ip', 1600)).toBe(0);
  });
});
