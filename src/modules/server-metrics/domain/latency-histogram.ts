/**
 * 응답 시간 구간(ms)의 상한. 마지막 구간은 10000ms 초과.
 * 바꾸면 이미 저장된 duration_buckets와 뜻이 달라지므로 늘리기만 한다면 새 마이그레이션과 함께 바꾼다.
 */
export const LATENCY_BOUNDS_MS = [
  5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000,
] as const;

export const LATENCY_BUCKET_COUNT = LATENCY_BOUNDS_MS.length + 1;

export function emptyHistogram(): number[] {
  return new Array<number>(LATENCY_BUCKET_COUNT).fill(0);
}

export function latencyBucketIndex(durationMs: number): number {
  for (let i = 0; i < LATENCY_BOUNDS_MS.length; i++) {
    if (durationMs <= LATENCY_BOUNDS_MS[i]) return i;
  }
  return LATENCY_BOUNDS_MS.length;
}

export function mergeHistograms(a: number[], b: number[]): number[] {
  const out = emptyHistogram();
  for (let i = 0; i < LATENCY_BUCKET_COUNT; i++) {
    out[i] = (a[i] ?? 0) + (b[i] ?? 0);
  }
  return out;
}

/**
 * 히스토그램에서 백분위 근삿값. 해당 구간의 상한을 돌려주고,
 * 마지막 구간이면(또는 상한이 최댓값보다 크면) 최댓값을 쓴다.
 */
export function histogramPercentile(
  histogram: number[],
  percentile: number,
  maxMs: number | null,
): number | null {
  const total = histogram.reduce((sum, n) => sum + n, 0);
  if (total === 0) return null;
  const target = Math.ceil(total * percentile);
  let cumulative = 0;
  for (let i = 0; i < histogram.length; i++) {
    cumulative += histogram[i];
    if (cumulative >= target) {
      const bound = i < LATENCY_BOUNDS_MS.length ? LATENCY_BOUNDS_MS[i] : null;
      if (bound === null) return maxMs;
      return maxMs !== null ? Math.min(bound, maxMs) : bound;
    }
  }
  return maxMs;
}
