import { FixedWindowLimiter } from './fixed-window-limiter';

describe('FixedWindowLimiter', () => {
  it('allows up to the limit and reports the wait after that', () => {
    const limiter = new FixedWindowLimiter(2, 60_000);
    expect(limiter.hit('a', 0)).toBe(0);
    expect(limiter.hit('a', 1_000)).toBe(0);
    expect(limiter.hit('a', 10_000)).toBe(50_000);
    expect(limiter.hit('b', 10_000)).toBe(0);
  });

  it('starts a new window after the window passes', () => {
    const limiter = new FixedWindowLimiter(1, 60_000);
    limiter.hit('a', 0);
    expect(limiter.hit('a', 59_999)).toBeGreaterThan(0);
    expect(limiter.hit('a', 60_000)).toBe(0);
  });
});
