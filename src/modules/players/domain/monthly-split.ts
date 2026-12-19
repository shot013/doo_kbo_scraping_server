/**
 * 선수 상세 월별 타율·평균자책 그래프(KAN-176)의 월 묶음과 표본 기준.
 * 3월과 10월은 경기 수가 적어 값이 튀므로 옆 달과 묶어 여섯 칸으로 고정한다(킥오프 7143425, 사용자 확정 2026-12-19).
 * 3월 이전과 10월 이후 정규시즌 경기(우천 순연 잔여 경기 등)는 맨 앞·맨 뒤 칸에 넣는다.
 */
export interface MonthBucket {
  months: number[];
  label: string;
}

export const MONTH_BUCKETS: readonly MonthBucket[] = [
  { months: [3, 4], label: '3~4월' },
  { months: [5], label: '5월' },
  { months: [6], label: '6월' },
  { months: [7], label: '7월' },
  { months: [8], label: '8월' },
  { months: [9, 10], label: '9~10월' },
];

/**
 * 이보다 적으면 앱이 속 빈 점으로 그린다. 주전 타자는 한 달에 약 80~100타수, 선발 투수는 약 25~35이닝이다.
 * 타자는 주전의 1/4 정도(대략 5경기)로 잡았다. 투수는 주력 불펜도 한 칸 평균이 9이닝쯤(2026 조동욱 75경기
 * 56⅓이닝)이라 10이닝이면 불펜의 거의 모든 달이 표본 적음이 되므로 5이닝으로 잡았다(디자인·리뷰 의견, 2026-12-19).
 */
export const LOW_SAMPLE_AT_BATS = 20;
export const LOW_SAMPLE_OUTS = 15;

export interface MonthlyBattingInput {
  month: number;
  games: number;
  atBats: number;
  hits: number;
}

export interface MonthlyPitchingInput {
  month: number;
  games: number;
  outs: number;
  earnedRuns: number;
}

export interface MonthlyBattingStat {
  months: number[];
  label: string;
  games: number;
  atBats: number;
  hits: number;
  /** 안타 ÷ 타수, 소수 셋째 자리. 출전이 없거나 타수가 0이면 null. */
  avg: string | null;
  lowSample: boolean;
}

export interface MonthlyPitchingStat {
  months: number[];
  label: string;
  games: number;
  /** KBO 표기(5.1 = 5⅓이닝). */
  inningsPitched: string;
  earnedRuns: number;
  /** 자책점 × 9 ÷ 이닝, 소수 둘째 자리. 출전이 없거나 아웃을 하나도 못 잡았으면 null. */
  era: string | null;
  lowSample: boolean;
}

export function bucketIndexOf(month: number): number {
  if (month <= 4) return 0;
  if (month >= 9) return MONTH_BUCKETS.length - 1;
  return month - 4;
}

/** 출전이 하나도 없으면 빈 배열(앱이 카드를 숨김), 있으면 여섯 칸 전부를 돌려준다. */
export function buildMonthlyBattingStats(
  rows: MonthlyBattingInput[],
): MonthlyBattingStat[] {
  const sums = MONTH_BUCKETS.map(() => ({ games: 0, atBats: 0, hits: 0 }));
  for (const row of rows) {
    const sum = sums[bucketIndexOf(row.month)];
    sum.games += row.games;
    sum.atBats += row.atBats;
    sum.hits += row.hits;
  }
  if (sums.every((sum) => sum.games === 0)) return [];

  return MONTH_BUCKETS.map((bucket, index) => {
    const { games, atBats, hits } = sums[index];
    return {
      months: [...bucket.months],
      label: bucket.label,
      games,
      atBats,
      hits,
      avg: atBats > 0 ? (hits / atBats).toFixed(3) : null,
      lowSample: games > 0 && atBats < LOW_SAMPLE_AT_BATS,
    };
  });
}

/** 출전이 하나도 없으면 빈 배열(앱이 카드를 숨김), 있으면 여섯 칸 전부를 돌려준다. */
export function buildMonthlyPitchingStats(
  rows: MonthlyPitchingInput[],
): MonthlyPitchingStat[] {
  const sums = MONTH_BUCKETS.map(() => ({ games: 0, outs: 0, earnedRuns: 0 }));
  for (const row of rows) {
    const sum = sums[bucketIndexOf(row.month)];
    sum.games += row.games;
    sum.outs += row.outs;
    sum.earnedRuns += row.earnedRuns;
  }
  if (sums.every((sum) => sum.games === 0)) return [];

  return MONTH_BUCKETS.map((bucket, index) => {
    const { games, outs, earnedRuns } = sums[index];
    return {
      months: [...bucket.months],
      label: bucket.label,
      games,
      inningsPitched: `${Math.floor(outs / 3)}.${outs % 3}`,
      earnedRuns,
      era: outs > 0 ? ((earnedRuns * 27) / outs).toFixed(2) : null,
      lowSample: games > 0 && outs < LOW_SAMPLE_OUTS,
    };
  });
}
