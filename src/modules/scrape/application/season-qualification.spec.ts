import {
  inningsPitchedToOuts,
  isBattingQualified,
  isPitchingQualified,
  planQualification,
  requiredPlateAppearances,
} from './season-qualification';

interface Row {
  teamCode: string;
  playerName: string;
  plateAppearances: number;
}

const judge = (row: Row, games: number) =>
  isBattingQualified(row.plateAppearances, games);

describe('season qualification', () => {
  it('규정타석은 팀 경기 수 × 3.1에서 소수점을 버린다', () => {
    expect(requiredPlateAppearances(144)).toBe(446);
    expect(requiredPlateAppearances(10)).toBe(31);
    expect(isBattingQualified(446, 144)).toBe(true);
    expect(isBattingQualified(445, 144)).toBe(false);
    expect(isBattingQualified(0, 0)).toBe(false);
  });

  it('규정이닝은 팀 경기 수 이상이고 1/3 단위를 반영한다', () => {
    expect(inningsPitchedToOuts('143.2')).toBe(431);
    expect(inningsPitchedToOuts('abc')).toBeNull();
    expect(isPitchingQualified('144.0', 144)).toBe(true);
    expect(isPitchingQualified('143.2', 144)).toBe(false);
    expect(isPitchingQualified('0.0', 0)).toBe(false);
  });

  it('스크랩하지 않은 기존 행도 다시 판정한다', () => {
    const teamGames = new Map([['LG', 144]]);
    const plan = planQualification<Row>(
      [{ teamCode: 'LG', playerName: 'A', plateAppearances: 500 }],
      [
        {
          id: 1,
          teamCode: 'LG',
          playerName: 'A',
          plateAppearances: 400,
          qualified: false,
        },
        {
          id: 2,
          teamCode: 'LG',
          playerName: 'B',
          plateAppearances: 450,
          qualified: false,
        },
        {
          id: 3,
          teamCode: 'LG',
          playerName: 'C',
          plateAppearances: 10,
          qualified: true,
        },
        {
          id: 4,
          teamCode: 'LG',
          playerName: 'D',
          plateAppearances: 460,
          qualified: true,
        },
      ],
      teamGames,
      judge,
    );
    expect(plan.scrapedFlags).toEqual([true]);
    expect(plan.qualifyIds).toEqual([2]);
    expect(plan.unqualifyIds).toEqual([3]);
    expect(plan.qualifiedCount).toBe(3);
    expect(plan.anomaly).toBe(false);
  });

  it('경기를 치렀는데 0명이면 기존 값을 유지한다', () => {
    const plan = planQualification<Row>(
      [
        { teamCode: 'LG', playerName: 'A', plateAppearances: 10 },
        { teamCode: 'LG', playerName: 'N', plateAppearances: 10 },
      ],
      [
        {
          id: 1,
          teamCode: 'LG',
          playerName: 'A',
          plateAppearances: 500,
          qualified: true,
        },
      ],
      new Map([['LG', 144]]),
      judge,
    );
    expect(plan.anomaly).toBe(true);
    expect(plan.scrapedFlags).toEqual([true, false]);
    expect(plan.qualifyIds).toEqual([]);
    expect(plan.unqualifyIds).toEqual([]);
  });

  it('순위가 없으면(개막 전) 경고 없이 모두 미달이다', () => {
    const plan = planQualification<Row>(
      [{ teamCode: 'LG', playerName: 'A', plateAppearances: 0 }],
      [],
      new Map(),
      judge,
    );
    expect(plan.anomaly).toBe(false);
    expect(plan.scrapedFlags).toEqual([false]);
  });
});
