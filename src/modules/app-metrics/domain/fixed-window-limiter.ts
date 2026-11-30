interface WindowState {
  windowStart: number;
  count: number;
}

const PRUNE_THRESHOLD = 10_000;

/** 키별 고정 창 호출 수 제한. 서버가 한 대라 메모리에서 센다. */
export class FixedWindowLimiter {
  private readonly windows = new Map<string, WindowState>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** 한 번 센다. 허용이면 0, 넘었으면 창이 끝날 때까지 남은 ms. */
  hit(key: string, now: number = Date.now()): number {
    let state = this.windows.get(key);
    if (!state || now - state.windowStart >= this.windowMs) {
      state = { windowStart: now, count: 0 };
      this.windows.set(key, state);
      this.prune(now);
    }
    state.count += 1;
    if (state.count <= this.limit) return 0;
    return state.windowStart + this.windowMs - now;
  }

  private prune(now: number): void {
    if (this.windows.size < PRUNE_THRESHOLD) return;
    for (const [key, state] of this.windows) {
      if (now - state.windowStart >= this.windowMs) this.windows.delete(key);
    }
  }
}
