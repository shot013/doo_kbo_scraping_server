import { toStatKey } from '../infrastructure/scrapers/season-stats.scraper';

/**
 * KBO 규정타석은 팀 경기 수 × 3.1(소수점 버림), 규정이닝은 팀 경기 수 × 1이다.
 * 예전에는 팀 필터 없는 KBO 기본 페이지를 규정 충족 목록으로 썼지만, 시즌이 끝난 뒤
 * 그 페이지 내용이 바뀌어 전원이 미달로 저장된 적이 있어(KAN-81) 저장한 숫자로 직접 판정한다.
 */
export function requiredPlateAppearances(teamGames: number): number {
  return Math.floor((teamGames * 31) / 10);
}

export function isBattingQualified(
  plateAppearances: number,
  teamGames: number,
): boolean {
  return (
    teamGames > 0 && plateAppearances >= requiredPlateAppearances(teamGames)
  );
}

/** "N.1"/"N.2" 표기(N+1/3, N+2/3이닝)를 아웃 수로 바꾼다. 알 수 없는 표기는 null. */
export function inningsPitchedToOuts(inningsPitched: string): number | null {
  const match = /^(\d+)\.([012])$/.exec(inningsPitched);
  if (!match) return null;
  return Number(match[1]) * 3 + Number(match[2]);
}

export function isPitchingQualified(
  inningsPitched: string,
  teamGames: number,
): boolean {
  const outs = inningsPitchedToOuts(inningsPitched);
  return teamGames > 0 && outs !== null && outs >= teamGames * 3;
}

interface StatKeyed {
  teamCode: string;
  playerName: string;
}

export interface QualificationPlan {
  /** 이번에 스크랩한 행에 저장할 qualified 값 (scraped와 같은 순서) */
  scrapedFlags: boolean[];
  /** 이번 스크랩에 없던 기존 행 중 qualified를 true/false로 바꿀 id */
  qualifyIds: number[];
  unqualifyIds: number[];
  qualifiedCount: number;
  /** 경기를 치른 팀이 있는데 판정이 0명이면 기존 값을 유지한다 */
  anomaly: boolean;
}

/**
 * 시즌 기록 스크랩은 팀마다 첫 페이지만 갱신하므로, 이번에 스크랩하지 않은 기존 행까지
 * 같은 기준으로 다시 판정한다.
 */
export function planQualification<T extends StatKeyed>(
  scraped: T[],
  existing: (T & { id: number; qualified: boolean })[],
  teamGames: ReadonlyMap<string, number>,
  isQualified: (row: T, teamGames: number) => boolean,
): QualificationPlan {
  const judge = (row: T): boolean =>
    isQualified(row, teamGames.get(row.teamCode) ?? 0);
  const scrapedKeys = new Set(
    scraped.map((row) => toStatKey(row.teamCode, row.playerName)),
  );
  const rest = existing.filter(
    (row) => !scrapedKeys.has(toStatKey(row.teamCode, row.playerName)),
  );

  const scrapedFlags = scraped.map(judge);
  const restFlags = rest.map(judge);
  const qualifiedCount = [...scrapedFlags, ...restFlags].filter(Boolean).length;
  const anomaly =
    qualifiedCount === 0 && [...teamGames.values()].some((games) => games > 0);

  if (anomaly) {
    const existingByKey = new Map(
      existing.map((row) => [toStatKey(row.teamCode, row.playerName), row]),
    );
    return {
      scrapedFlags: scraped.map(
        (row) =>
          existingByKey.get(toStatKey(row.teamCode, row.playerName))
            ?.qualified ?? false,
      ),
      qualifyIds: [],
      unqualifyIds: [],
      qualifiedCount,
      anomaly,
    };
  }

  return {
    scrapedFlags,
    qualifyIds: rest
      .filter((row, i) => restFlags[i] && !row.qualified)
      .map((row) => row.id),
    unqualifyIds: rest
      .filter((row, i) => !restFlags[i] && row.qualified)
      .map((row) => row.id),
    qualifiedCount,
    anomaly,
  };
}
