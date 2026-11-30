export interface LoginAttemptLimiterOptions {
  maxFailures: number;
  windowMs: number;
  lockMs: number;
}

interface AttemptState {
  failures: number[];
  lockedUntil: number;
}

/** IP별 로그인 실패를 메모리에서 센다. 서버가 한 대라 공유 저장소가 필요 없다. */
export class LoginAttemptLimiter {
  private readonly states = new Map<string, AttemptState>();

  constructor(private readonly options: LoginAttemptLimiterOptions) {}

  /** 잠겨 있으면 남은 ms, 아니면 0. */
  lockedFor(key: string, now: number = Date.now()): number {
    const state = this.states.get(key);
    if (!state) return 0;
    return Math.max(0, state.lockedUntil - now);
  }

  recordFailure(key: string, now: number = Date.now()): void {
    const state = this.states.get(key) ?? { failures: [], lockedUntil: 0 };
    state.failures = state.failures.filter(
      (t) => now - t < this.options.windowMs,
    );
    state.failures.push(now);
    if (state.failures.length >= this.options.maxFailures) {
      state.lockedUntil = now + this.options.lockMs;
      state.failures = [];
    }
    this.states.set(key, state);
    this.prune(now);
  }

  recordSuccess(key: string): void {
    this.states.delete(key);
  }

  private prune(now: number): void {
    if (this.states.size < 1000) return;
    for (const [key, state] of this.states) {
      const recent = state.failures.some(
        (t) => now - t < this.options.windowMs,
      );
      if (!recent && state.lockedUntil <= now) this.states.delete(key);
    }
  }
}
