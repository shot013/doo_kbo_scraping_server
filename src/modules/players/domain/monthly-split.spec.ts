import {
  bucketIndexOf,
  buildMonthlyBattingStats,
  buildMonthlyPitchingStats,
} from './monthly-split';

describe('bucketIndexOf', () => {
  it('3~4월을 첫 칸, 9~10월을 마지막 칸으로 묶는다', () => {
    expect([3, 4, 5, 6, 7, 8, 9, 10].map(bucketIndexOf)).toEqual([
      0, 0, 1, 2, 3, 4, 5, 5,
    ]);
  });

  it('3월 이전과 10월 이후 경기는 맨 앞·맨 뒤 칸에 넣는다', () => {
    expect(bucketIndexOf(2)).toBe(0);
    expect(bucketIndexOf(11)).toBe(5);
  });
});

describe('buildMonthlyBattingStats', () => {
  it('기록이 하나도 없으면 빈 배열을 돌려준다', () => {
    expect(buildMonthlyBattingStats([])).toEqual([]);
  });

  it('3월과 4월을 더해 타율을 계산하고 출전 없는 달은 null로 둔다', () => {
    const result = buildMonthlyBattingStats([
      { month: 3, games: 2, atBats: 8, hits: 3 },
      { month: 4, games: 20, atBats: 72, hits: 22 },
      { month: 6, games: 3, atBats: 10, hits: 4 },
    ]);

    expect(result).toHaveLength(6);
    expect(result[0]).toEqual({
      months: [3, 4],
      label: '3~4월',
      games: 22,
      atBats: 80,
      hits: 25,
      avg: '0.313',
      lowSample: false,
    });
    expect(result[1]).toEqual({
      months: [5],
      label: '5월',
      games: 0,
      atBats: 0,
      hits: 0,
      avg: null,
      lowSample: false,
    });
    expect(result[2].avg).toBe('0.400');
    expect(result[2].lowSample).toBe(true);
  });

  it('출전했지만 타수가 0인 달은 avg가 null이고 표본 부족으로 표시한다', () => {
    const result = buildMonthlyBattingStats([
      { month: 7, games: 2, atBats: 0, hits: 0 },
    ]);
    expect(result[3]).toMatchObject({ games: 2, avg: null, lowSample: true });
  });
});

describe('buildMonthlyPitchingStats', () => {
  it('기록이 하나도 없으면 빈 배열을 돌려준다', () => {
    expect(buildMonthlyPitchingStats([])).toEqual([]);
  });

  it('아웃 수로 더해 이닝과 평균자책을 계산한다', () => {
    // 9월 20⅓이닝(61아웃) + 10월 5⅔이닝(17아웃) = 26이닝(78아웃), 자책 7
    const result = buildMonthlyPitchingStats([
      { month: 9, games: 4, outs: 61, earnedRuns: 5 },
      { month: 10, games: 1, outs: 17, earnedRuns: 2 },
    ]);

    expect(result[5]).toEqual({
      months: [9, 10],
      label: '9~10월',
      games: 5,
      inningsPitched: '26.0',
      earnedRuns: 7,
      era: '2.42',
      lowSample: false,
    });
    expect(result[0]).toMatchObject({
      games: 0,
      inningsPitched: '0.0',
      era: null,
      lowSample: false,
    });
  });

  it('5이닝 미만은 표본 부족, 아웃을 못 잡았으면 era가 null이다', () => {
    const result = buildMonthlyPitchingStats([
      { month: 5, games: 6, outs: 14, earnedRuns: 2 },
      { month: 6, games: 4, outs: 15, earnedRuns: 1 },
      { month: 8, games: 1, outs: 0, earnedRuns: 3 },
    ]);
    expect(result[1]).toMatchObject({
      inningsPitched: '4.2',
      era: '3.86',
      lowSample: true,
    });
    expect(result[2]).toMatchObject({
      inningsPitched: '5.0',
      lowSample: false,
    });
    expect(result[4]).toMatchObject({ era: null, lowSample: true });
  });
});
